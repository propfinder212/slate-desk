type IdentityResult = { verified: boolean };

export async function canUsePaidApi(request: Request): Promise<boolean> {
  const mod = (await import("../cursor/identity.js")) as {
    getIdentity: (request: Request) => Promise<IdentityResult>;
  };
  const identity = await mod.getIdentity(request);
  return identity.verified === true;
}
