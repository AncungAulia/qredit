import { accountFrom, checkAuth, reportText, type MessageAuth } from "@qredit/qore";

// Throwaway accounts from public test mnemonics. They hold no funds and are used nowhere else.
const MNEMONICS = {
  operatorA: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
  operatorB: "legal winner thank year wave sausage worth useful legal winner thank yellow",
  relayer: "letter advice cage absurd amount doctor acoustic avoid letter advice cage above",
  treasury: "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong",
} as const;

export const CHAIN_ID = "qorechain-test";
export const VAULT = "0x37bbb37dd96a973a22ca64bc809a8bc4d54b03d4";
export const REPORT_HASH = `0x${"ab12".repeat(16)}`;

export type TestAccount = Awaited<ReturnType<typeof accountFrom>>;

export async function testAccounts(): Promise<Record<keyof typeof MNEMONICS, TestAccount>> {
  const entries = await Promise.all(Object.entries(MNEMONICS).map(async ([k, mnemonic]) => [k, await accountFrom({ mnemonic })] as const));
  return Object.fromEntries(entries) as Record<keyof typeof MNEMONICS, TestAccount>;
}

/** Checks `auth` for a report with the account's own public key, the way a reader would with the on-chain key. */
export function verifyReport(auth: unknown, o: { account: TestAccount; vault?: string; orderId: string; reportHash?: string; chainId?: string }) {
  return checkAuth({
    chainId: o.chainId ?? CHAIN_ID,
    text: reportText({ vault: o.vault ?? VAULT, orderId: o.orderId, reportHash: (o.reportHash ?? REPORT_HASH) as `0x${string}` }),
    signer: o.account.evm,
    auth,
    readKey: async () => o.account.pqc.publicKey,
  });
}

const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
const hex = (u: Uint8Array) => Buffer.from(u).toString("hex");

/** Fragments of a secret value in every form it could leak in (base64, hex, with and without 0x), taken from several places. */
export function fragments(bytes: Uint8Array, size = 24): string[] {
  const out: string[] = [];
  for (const at of [0, 7, Math.floor(bytes.length / 2), bytes.length - size]) {
    const piece = bytes.slice(at, at + size);
    out.push(hex(piece));
    for (const shift of [0, 1, 2]) out.push(b64(bytes.slice(at + shift, at + shift + 30)).slice(0, 24)); // base64 depends on the byte offset
  }
  return out;
}

export const signatureFragments = (auth: MessageAuth) => {
  const bytes = Uint8Array.from(Buffer.from(auth.signature, "base64"));
  return [...fragments(bytes), auth.signature.slice(0, 40), auth.signature.slice(2000, 2040), auth.signature.slice(-40)];
};
