import { createHash, randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "./generated/prisma/client.ts";
import { InputError, isUuid } from "./validation.ts";
import { normalizeRecipeUrl } from "../../../packages/shared/src/recipe-url.ts";

const privateTokenPattern = /^[a-f0-9]{64}$/;
const allowedOrderFields = new Set([
  "submissionKey",
  "privateToken",
  "name",
  "phone",
  "address",
  "shareConsent",
  "recipeUrl",
  "recipeName",
  "servings",
  "ingredients",
]);

export type OrderIngredient = Prisma.InputJsonObject & {
  text: string;
  notAdjusted: boolean;
};

interface ValidatedOrder {
  submissionKey: string;
  privateToken: string;
  name: string;
  phone: string;
  address: string;
  recipeUrl: string;
  recipeName: string;
  servings: string;
  ingredients: OrderIngredient[];
}

export function createPrivateToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashPrivateToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function validatePrivateToken(token: string): void {
  if (!privateTokenPattern.test(token)) {
    throw new InputError("The private link is invalid.", 404);
  }
}

function requiredText(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new InputError(`${field} is required.`);
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new InputError(`${field} must be between 1 and ${maxLength} characters.`);
  }
  return normalized;
}

function validateOrderInput(input: unknown, origin: URL): ValidatedOrder {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new InputError("The order must be a JSON object.");
  }
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((key) => !allowedOrderFields.has(key))) {
    throw new InputError("The order contains unsupported fields.");
  }
  if (!isUuid(record.submissionKey)) {
    throw new InputError("The submission ID is invalid.");
  }
  if (
    typeof record.privateToken !== "string" ||
    !privateTokenPattern.test(record.privateToken)
  ) {
    throw new InputError("The private order link is invalid.");
  }
  if (record.shareConsent !== true) {
    throw new InputError("Consent to share contact details is required.");
  }

  const phone = requiredText(record.phone, "Phone", 32);
  if (!/^[+()\d .-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7) {
    throw new InputError("Enter a valid phone number.");
  }

  let recipeUrl: string;
  try {
    recipeUrl = normalizeRecipeUrl(requiredText(record.recipeUrl, "Recipe URL", 4096));
  } catch {
    throw new InputError("The recipe URL is invalid.");
  }
  if (new URL(recipeUrl).origin !== origin.origin || recipeUrl.length > 2048) {
    throw new InputError("The recipe URL must use the allowed page origin.", 403);
  }

  if (!Array.isArray(record.ingredients) || record.ingredients.length === 0) {
    throw new InputError("Select at least one ingredient.");
  }
  if (record.ingredients.length > 100) {
    throw new InputError("An order can contain at most 100 ingredients.");
  }
  const ingredients = record.ingredients.map((value): OrderIngredient => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new InputError("An ingredient is invalid.");
    }
    const ingredient = value as Record<string, unknown>;
    if (
      Object.keys(ingredient).some(
        (key) => !["text", "notAdjusted"].includes(key),
      ) ||
      typeof ingredient.notAdjusted !== "boolean"
    ) {
      throw new InputError("An ingredient is invalid.");
    }
    return {
      text: requiredText(ingredient.text, "Ingredient", 500),
      notAdjusted: ingredient.notAdjusted,
    };
  });

  return {
    submissionKey: record.submissionKey,
    privateToken: record.privateToken,
    name: requiredText(record.name, "Name", 120),
    phone,
    address: requiredText(record.address, "Address", 500),
    recipeUrl,
    recipeName: requiredText(record.recipeName, "Recipe name", 200),
    servings: requiredText(record.servings, "Servings", 80),
    ingredients,
  };
}

function isUniqueConstraint(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function createShop(
  prisma: PrismaClient,
  publicKey: string,
  name: string,
): Promise<{ name: string; privateToken: string }> {
  const shopName = requiredText(name, "Shop name", 120);
  const site = await prisma.site.findUnique({
    where: { publicKey },
    select: { id: true, shop: { select: { id: true } } },
  });
  if (!site) throw new InputError("No site matches that key.", 404);
  if (site.shop) throw new InputError("This site already has a test shop.", 409);

  const privateToken = createPrivateToken();
  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.shop.create({
        data: {
          siteId: site.id,
          name: shopName,
          privateTokenHash: hashPrivateToken(privateToken),
        },
      });
      await transaction.site.update({
        where: { id: site.id },
        data: { orderingEnabled: true },
      });
    });
  } catch (error) {
    if (isUniqueConstraint(error)) {
      throw new InputError("This site already has a test shop.", 409);
    }
    throw error;
  }
  return { name: shopName, privateToken };
}

export async function rotateShopPrivateToken(
  prisma: PrismaClient,
  publicKey: string,
): Promise<{ name: string; privateToken: string }> {
  const site = await prisma.site.findUnique({
    where: { publicKey },
    select: { shop: { select: { id: true, name: true } } },
  });
  if (!site?.shop) throw new InputError("No test shop matches that site key.", 404);

  const privateToken = createPrivateToken();
  await prisma.shop.update({
    where: { id: site.shop.id },
    data: { privateTokenHash: hashPrivateToken(privateToken) },
  });
  return { name: site.shop.name, privateToken };
}

export async function createOrder(
  prisma: PrismaClient,
  siteId: string,
  input: unknown,
  origin: URL,
): Promise<{ id: string; status: "requested"; orderPath: string; duplicate: boolean }> {
  const order = validateOrderInput(input, origin);
  const site = await prisma.site.findUnique({
    where: { id: siteId },
    select: {
      name: true,
      orderingEnabled: true,
      shop: { select: { id: true } },
    },
  });
  if (!site?.orderingEnabled || !site.shop) {
    throw new InputError("Ordering is not enabled for this site.", 404);
  }

  const privateTokenHash = hashPrivateToken(order.privateToken);
  const existing = await prisma.order.findUnique({
    where: { submissionKey: order.submissionKey },
    select: { id: true, privateTokenHash: true },
  });
  if (existing) {
    if (existing.privateTokenHash !== privateTokenHash) {
      throw new InputError("This submission ID has already been used.", 409);
    }
    return {
      id: existing.id,
      status: "requested",
      orderPath: `/order/#${order.privateToken}`,
      duplicate: true,
    };
  }

  try {
    const created = await prisma.order.create({
      data: {
        shopId: site.shop.id,
        submissionKey: order.submissionKey,
        privateTokenHash,
        name: order.name,
        phone: order.phone,
        address: order.address,
        shareConsentAt: new Date(),
        recipeUrl: order.recipeUrl,
        recipeName: order.recipeName,
        websiteName: site.name,
        servings: order.servings,
        ingredients: order.ingredients,
      },
      select: { id: true },
    });
    return {
      id: created.id,
      status: "requested",
      orderPath: `/order/#${order.privateToken}`,
      duplicate: false,
    };
  } catch (error) {
    if (!isUniqueConstraint(error)) throw error;
    const duplicate = await prisma.order.findUnique({
      where: { submissionKey: order.submissionKey },
      select: { id: true, privateTokenHash: true },
    });
    if (!duplicate || duplicate.privateTokenHash !== privateTokenHash) {
      throw new InputError("This submission ID has already been used.", 409);
    }
    return {
      id: duplicate.id,
      status: "requested",
      orderPath: `/order/#${order.privateToken}`,
      duplicate: true,
    };
  }
}

export async function getPrivateOrder(
  prisma: PrismaClient,
  privateToken: string,
): Promise<{
  id: string;
  status: string;
  recipeName: string;
  websiteName: string;
  pricePaise: number | null;
}> {
  validatePrivateToken(privateToken);
  const order = await prisma.order.findUnique({
    where: { privateTokenHash: hashPrivateToken(privateToken) },
    select: {
      id: true,
      status: true,
      recipeName: true,
      websiteName: true,
      pricePaise: true,
    },
  });
  if (!order) throw new InputError("The private order link is invalid.", 404);
  return order;
}

export async function getShopOrders(
  prisma: PrismaClient,
  privateToken: string,
): Promise<Array<{
  id: string;
  status: string;
  name: string | null;
  phone: string | null;
  address: string | null;
  recipeUrl: string;
  recipeName: string;
  websiteName: string;
  servings: string;
  ingredients: Prisma.JsonValue;
  pricePaise: number | null;
  createdAt: Date;
}>> {
  validatePrivateToken(privateToken);
  const shop = await prisma.shop.findUnique({
    where: { privateTokenHash: hashPrivateToken(privateToken) },
    select: { id: true },
  });
  if (!shop) throw new InputError("The private shop link is invalid.", 404);
  return prisma.order.findMany({
    where: { shopId: shop.id },
    select: {
      id: true,
      status: true,
      name: true,
      phone: true,
      address: true,
      recipeUrl: true,
      recipeName: true,
      websiteName: true,
      servings: true,
      ingredients: true,
      pricePaise: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getShopOrderForSheet(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
): Promise<{
  id: string;
  name: string | null;
  recipeUrl: string;
  recipeName: string;
  websiteName: string;
  servings: string;
  ingredients: Prisma.JsonValue;
}> {
  const order = await findShopOrder(prisma, privateToken, orderId);
  const sheet = await prisma.order.findFirst({
    where: { id: order.id, shopId: order.shopId },
    select: {
      id: true,
      name: true,
      recipeUrl: true,
      recipeName: true,
      websiteName: true,
      servings: true,
      ingredients: true,
    },
  });
  if (!sheet) throw new InputError("The order was not found.", 404);
  return sheet;
}

async function findShopOrder(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
): Promise<{ id: string; shopId: string; status: string }> {
  validatePrivateToken(privateToken);
  if (!isUuid(orderId)) throw new InputError("The order ID is invalid.", 404);
  const shop = await prisma.shop.findUnique({
    where: { privateTokenHash: hashPrivateToken(privateToken) },
    select: { id: true },
  });
  if (!shop) throw new InputError("The private shop link is invalid.", 404);
  const order = await prisma.order.findFirst({
    where: { id: orderId, shopId: shop.id },
    select: { id: true, shopId: true, status: true },
  });
  if (!order) throw new InputError("The order was not found.", 404);
  return order;
}

export async function setOrderPrice(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
  rupees: unknown,
): Promise<{ id: string; status: "priced"; pricePaise: number }> {
  const order = await findShopOrder(prisma, privateToken, orderId);
  const pricePaise = parsePrice(rupees);
  if (order.status !== "requested") {
    throw new InputError("Only requested orders can be priced.", 409);
  }
  const result = await prisma.order.updateMany({
    where: { id: order.id, shopId: order.shopId, status: "requested" },
    data: { status: "priced", pricePaise },
  });
  if (result.count !== 1) {
    throw new InputError("The order status changed; reload and try again.", 409);
  }
  return { id: order.id, status: "priced", pricePaise };
}

function parsePrice(value: unknown): number {
  if (
    typeof value !== "string" ||
    !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value)
  ) {
    throw new InputError("Enter a valid price in rupees.");
  }
  const [rupees, paise = ""] = value.split(".");
  const pricePaise = Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
  if (!Number.isSafeInteger(pricePaise) || pricePaise <= 0) {
    throw new InputError("Enter a valid price in rupees.");
  }
  return pricePaise;
}

async function transitionPrivateOrder(
  prisma: PrismaClient,
  privateToken: string,
  allowedStatuses: string[],
  nextStatus: "accepted" | "cancelled",
): Promise<{ id: string; status: string; pricePaise: number | null }> {
  validatePrivateToken(privateToken);
  const order = await prisma.order.findUnique({
    where: { privateTokenHash: hashPrivateToken(privateToken) },
    select: { id: true, status: true, pricePaise: true },
  });
  if (!order) throw new InputError("The private order link is invalid.", 404);
  if (!allowedStatuses.includes(order.status)) {
    throw new InputError("This status change is not allowed.", 409);
  }
  const result = await prisma.order.updateMany({
    where: { id: order.id, status: order.status },
    data: { status: nextStatus },
  });
  if (result.count !== 1) {
    throw new InputError("The order status changed; reload and try again.", 409);
  }
  return { id: order.id, status: nextStatus, pricePaise: order.pricePaise };
}

export function acceptPricedOrder(
  prisma: PrismaClient,
  privateToken: string,
): ReturnType<typeof transitionPrivateOrder> {
  return transitionPrivateOrder(prisma, privateToken, ["priced"], "accepted");
}

export function cancelReaderOrder(
  prisma: PrismaClient,
  privateToken: string,
): ReturnType<typeof transitionPrivateOrder> {
  return transitionPrivateOrder(
    prisma,
    privateToken,
    ["requested", "priced"],
    "cancelled",
  );
}

async function transitionShopOrder(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
  expectedStatus: "requested" | "accepted",
  nextStatus: "rejected" | "delivered",
): Promise<{ id: string; status: "rejected" | "delivered" }> {
  const order = await findShopOrder(prisma, privateToken, orderId);
  if (order.status !== expectedStatus) {
    throw new InputError("This status change is not allowed.", 409);
  }
  const result = await prisma.order.updateMany({
    where: {
      id: order.id,
      shopId: order.shopId,
      status: expectedStatus,
    },
    data: { status: nextStatus },
  });
  if (result.count !== 1) {
    throw new InputError("The order status changed; reload and try again.", 409);
  }
  return { id: order.id, status: nextStatus };
}

export function rejectShopOrder(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
): ReturnType<typeof transitionShopOrder> {
  return transitionShopOrder(prisma, privateToken, orderId, "requested", "rejected");
}

export function deliverShopOrder(
  prisma: PrismaClient,
  privateToken: string,
  orderId: string,
): ReturnType<typeof transitionShopOrder> {
  return transitionShopOrder(prisma, privateToken, orderId, "accepted", "delivered");
}

export async function deleteOrderPersonalDetails(
  prisma: PrismaClient,
  orderId: string,
): Promise<void> {
  if (!isUuid(orderId)) throw new InputError("The order ID is invalid.");
  const result = await prisma.order.updateMany({
    where: { id: orderId },
    data: {
      name: null,
      phone: null,
      address: null,
      shareConsentAt: null,
    },
  });
  if (result.count !== 1) throw new InputError("The order was not found.", 404);
}
