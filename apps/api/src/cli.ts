import { InputError } from "./validation.ts";
import { prisma } from "./db.ts";
import { createSite } from "./sites.ts";
import { getSevenDayReport } from "./report.ts";
import {
  createShop,
  deleteOrderPersonalDetails,
  rotateShopPrivateToken,
} from "./orders.ts";
import {
  createDashboardLink,
  replaceDashboardLink,
  revokeDashboardLink,
} from "./dashboard.ts";

function parseOptions(args: string[]): Map<string, string[]> {
  const options = new Map<string, string[]>();
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (key === "--") continue;
    if (!key.startsWith("--")) {
      throw new InputError(`Unexpected argument: ${key}`);
    }
    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      throw new InputError(`Missing value for ${key}.`);
    }
    const values = options.get(key) ?? [];
    values.push(value);
    options.set(key, values);
    index += 1;
  }
  return options;
}

function oneOption(options: Map<string, string[]>, key: string): string {
  const values = options.get(key) ?? [];
  if (values.length !== 1) {
    throw new InputError(`Provide ${key} exactly once.`);
  }
  return values[0];
}

function allowOnly(
  options: Map<string, string[]>,
  allowed: string[],
): void {
  for (const key of options.keys()) {
    if (!allowed.includes(key)) {
      throw new InputError(`Unsupported option: ${key}`);
    }
  }
}

async function run(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const options = parseOptions(args);
  if (command === "site:add") {
    allowOnly(options, ["--name", "--domain"]);
    const result = await createSite(
      prisma,
      oneOption(options, "--name"),
      options.get("--domain") ?? [],
    );
    console.log(`Site: ${result.name}`);
    console.log(`Allowed domains: ${result.domains.join(", ")}`);
    console.log(`Site key: ${result.publicKey}`);
    return;
  }
  if (command === "shop:add") {
    allowOnly(options, ["--site-key", "--name"]);
    const baseUrl = new URL(
      process.env.PUBLIC_BASE_URL ??
        `http://localhost:${process.env.API_PORT ?? "3000"}`,
    );
    if (
      !["http:", "https:"].includes(baseUrl.protocol) ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.pathname !== "/" ||
      baseUrl.search ||
      baseUrl.hash ||
      (baseUrl.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname))
    ) {
      throw new InputError(
        "PUBLIC_BASE_URL must be an HTTPS origin, or an HTTP localhost origin for development.",
      );
    }
    const result = await createShop(
      prisma,
      oneOption(options, "--site-key"),
      oneOption(options, "--name"),
    );
    console.log(`Shop: ${result.name}`);
    console.log(`Private shop link: ${new URL(`/shop/#${result.privateToken}`, baseUrl).href}`);
    return;
  }
  if (command === "shop:rotate-link") {
    allowOnly(options, ["--site-key"]);
    const baseUrl = new URL(
      process.env.PUBLIC_BASE_URL ??
        `http://localhost:${process.env.API_PORT ?? "3000"}`,
    );
    if (
      !["http:", "https:"].includes(baseUrl.protocol) ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.pathname !== "/" ||
      baseUrl.search ||
      baseUrl.hash ||
      (baseUrl.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname))
    ) {
      throw new InputError(
        "PUBLIC_BASE_URL must be an HTTPS origin, or an HTTP localhost origin for development.",
      );
    }
    const result = await rotateShopPrivateToken(
      prisma,
      oneOption(options, "--site-key"),
    );
    console.log(`Shop: ${result.name}`);
    console.log(`New private shop link: ${new URL(`/shop/#${result.privateToken}`, baseUrl).href}`);
    return;
  }
  if (
    command === "dashboard:add" ||
    command === "dashboard:replace-link"
  ) {
    allowOnly(options, ["--site-key"]);
    const baseUrl = new URL(
      process.env.PUBLIC_BASE_URL ??
        `http://localhost:${process.env.API_PORT ?? "3000"}`,
    );
    if (
      !["http:", "https:"].includes(baseUrl.protocol) ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.pathname !== "/" ||
      baseUrl.search ||
      baseUrl.hash ||
      (baseUrl.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "::1"].includes(baseUrl.hostname))
    ) {
      throw new InputError(
        "PUBLIC_BASE_URL must be an HTTPS origin, or an HTTP localhost origin for development.",
      );
    }
    const publicKey = oneOption(options, "--site-key");
    const result = command === "dashboard:add"
      ? await createDashboardLink(prisma, publicKey)
      : await replaceDashboardLink(prisma, publicKey);
    console.log(
      `Dashboard link (save it now): ${new URL(`/dashboard/#${result.privateToken}`, baseUrl).href}`,
    );
    return;
  }
  if (command === "dashboard:revoke-link") {
    allowOnly(options, ["--site-key"]);
    await revokeDashboardLink(prisma, oneOption(options, "--site-key"));
    console.log("Dashboard link revoked.");
    return;
  }
  if (command === "order:delete-personal-details") {
    allowOnly(options, ["--order-id"]);
    const orderId = oneOption(options, "--order-id");
    await deleteOrderPersonalDetails(prisma, orderId);
    console.log(`Personal details deleted for order ${orderId}.`);
    return;
  }
  if (command === "report") {
    allowOnly(options, ["--site-key"]);
    const publicKey = oneOption(options, "--site-key");
    const site = await prisma.site.findUnique({
      where: { publicKey },
      select: { id: true, name: true },
    });
    if (!site) throw new InputError("No site matches that key.", 404);
    const report = await getSevenDayReport(prisma, site.id);
    console.log(`${site.name} — last 7 days`);
    console.log("Recipe URL | Views | Opens | Copy/share | Completed page views");
    for (const row of report) {
      console.log(
        `${row.recipeUrl} | ${row.views} | ${row.opens} | ${row.copiesOrShares} | ${row.completedPageViews}`,
      );
    }
    return;
  }
  throw new InputError(
    "Usage: site:add --name <name> --domain <domain> [--domain <domain>] | shop:add --site-key <key> --name <name> | shop:rotate-link --site-key <key> | dashboard:add --site-key <key> | dashboard:replace-link --site-key <key> | dashboard:revoke-link --site-key <key> | order:delete-personal-details --order-id <id> | report --site-key <key>",
  );
}

run()
  .catch((error: unknown) => {
    if (error instanceof InputError) {
      console.error(error.message);
    } else {
      console.error(
        "[Cooksy API] Command failed:",
        error instanceof Error ? error.message : "Unknown error.",
      );
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
