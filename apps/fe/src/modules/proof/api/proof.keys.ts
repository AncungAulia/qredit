export const proofKeys = {
  business: (slug: string) => ["proof", "business", slug] as const,
  factoryCodeHash: ["proof", "factoryCodeHash"] as const,
  blockNumber: ["proof", "blockNumber"] as const,
  factoryVaults: ["proof", "factoryVaults"] as const,
};
