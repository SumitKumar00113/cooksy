import { randomBytes } from "node:crypto";
import { PrismaClient } from "./generated/prisma/client.ts";
import { normalizeDomain, InputError } from "./validation.ts";

export async function createSite(
  prisma: PrismaClient,
  name: string,
  inputDomains: string[],
): Promise<{ id: string; name: string; domains: string[]; publicKey: string }> {
  const normalizedName = name.trim();
  if (!normalizedName || normalizedName.length > 120) {
    throw new InputError("Site name must be between 1 and 120 characters.");
  }
  const domains = [...new Set(inputDomains.map(normalizeDomain))];
  if (domains.length === 0) {
    throw new InputError("At least one allowed domain is required.");
  }

  const publicKey = `cooksy_pk_${randomBytes(32).toString("base64url")}`;
  const site = await prisma.site.create({
    data: {
      name: normalizedName,
      publicKey,
      domains: { create: domains.map((domain) => ({ domain })) },
    },
    select: { id: true, name: true, domains: { select: { domain: true } } },
  });
  return {
    id: site.id,
    name: site.name,
    domains: site.domains.map(({ domain }) => domain),
    publicKey,
  };
}
