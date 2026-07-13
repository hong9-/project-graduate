/**
 * Self-relay reveal helper (architecture §3): fetch the KMS-decrypted tally
 * result plus its proof, ready to submit to SealedProcurement.reveal().
 * Anyone may run this — the proof, not the caller, carries the authority.
 */

interface PublicDecryptCapable {
  publicDecrypt(handles: (string | Uint8Array)[]): Promise<{
    clearValues: Record<string, bigint | boolean | string>;
    decryptionProof: string;
  }>;
}

interface RevealHandlesReadable {
  revealHandles(): Promise<[string, string] & { priceHandle: string; idxHandle: string }>;
}

export interface DecryptedTally {
  clearPrice: bigint; // gwei (ADR-019); uint64.max sentinel on failed tender
  clearIdx: bigint; // uint32.max sentinel on failed tender
  proof: string;
}

export async function fetchDecryptedTally(
  fhevm: PublicDecryptCapable,
  contract: RevealHandlesReadable,
): Promise<DecryptedTally> {
  const [priceHandle, idxHandle] = await contract.revealHandles();
  const res = await fhevm.publicDecrypt([priceHandle, idxHandle]);
  const byHandle = (h: string): bigint => {
    const key = Object.keys(res.clearValues).find((k) => k.toLowerCase() === h.toLowerCase());
    if (key === undefined) {
      throw new Error(`publicDecrypt result is missing handle ${h}`);
    }
    return res.clearValues[key] as bigint;
  };
  return { clearPrice: byHandle(priceHandle), clearIdx: byHandle(idxHandle), proof: res.decryptionProof };
}
