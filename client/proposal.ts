import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { keccak256 } from "ethers";

/**
 * Proposal confidentiality utilities (ADR-003).
 *
 * The original pdf bytes are hashed with keccak256 BEFORE encryption — the
 * on-chain proposalHash commits to the original document so the winner cannot
 * swap it after award. The encrypted payload layout follows data-model §5:
 *
 *   iv (12 bytes) ‖ ciphertext ‖ auth tag (16 bytes)   — AES-256-GCM
 *
 * The 32-byte key is delivered off-chain by the winner to the buyer alongside
 * the performance bond (ADR-016); losers' keys are never shared, so losing
 * proposals stay confidential forever.
 */

const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export interface EncryptedProposal {
  /** iv ‖ ciphertext ‖ tag — upload this to IPFS */
  payload: Buffer;
  /** keccak256 of the ORIGINAL pdf bytes — goes on-chain */
  proposalHash: string;
  /** AES-256 key — keep secret; winner hands it to the buyer off-chain */
  key: Buffer;
}

export function encryptProposal(original: Uint8Array, key: Buffer = randomBytes(32)): EncryptedProposal {
  if (key.length !== 32) {
    throw new Error("proposal key must be 32 bytes");
  }
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(original), cipher.final()]);
  const payload = Buffer.concat([iv, ciphertext, cipher.getAuthTag()]);
  return { payload, proposalHash: keccak256(original), key };
}

/** Throws if the payload was tampered with (GCM auth tag mismatch). */
export function decryptProposal(payload: Uint8Array, key: Buffer): Buffer {
  if (payload.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("payload too short");
  }
  const buf = Buffer.from(payload);
  const iv = buf.subarray(0, IV_LENGTH);
  const tag = buf.subarray(buf.length - TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH, buf.length - TAG_LENGTH);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Buyer-side check: does the decrypted document match the on-chain commitment? */
export function verifyProposal(original: Uint8Array, onchainProposalHash: string): boolean {
  return keccak256(original).toLowerCase() === onchainProposalHash.toLowerCase();
}
