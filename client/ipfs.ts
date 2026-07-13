import { keccak256 } from "ethers";

/**
 * IPFS pinning for encrypted proposals (Pinata REST, no extra dependency).
 *
 * Set PINATA_JWT (env var or `npx hardhat vars set PINATA_JWT`) to pin for
 * real. Without a JWT the upload degrades to a deterministic placeholder CID
 * derived from the payload hash — good enough for local/mock development,
 * clearly marked so it is never mistaken for a pinned object.
 */

const PINATA_PIN_URL = "https://api.pinata.cloud/pinning/pinFileToIPFS";
const DEFAULT_GATEWAY = "https://gateway.pinata.cloud/ipfs/";

export async function uploadToIpfs(payload: Uint8Array, opts: { jwt?: string; name?: string } = {}): Promise<string> {
  const jwt = opts.jwt ?? process.env.PINATA_JWT;
  if (!jwt) {
    // dev fallback: content-derived placeholder, NOT resolvable on IPFS
    console.warn("PINATA_JWT not set — using a local placeholder CID (dev only, not pinned)");
    return `local://${keccak256(payload).slice(2, 48)}`;
  }
  const form = new FormData();
  form.append("file", new Blob([Buffer.from(payload)]), opts.name ?? "proposal.enc");
  const res = await fetch(PINATA_PIN_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Pinata upload failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { IpfsHash: string };
  return `ipfs://${body.IpfsHash}`;
}

export async function fetchFromIpfs(cid: string, gateway: string = DEFAULT_GATEWAY): Promise<Uint8Array> {
  if (cid.startsWith("local://")) {
    throw new Error("placeholder CID (dev upload without PINATA_JWT) — nothing to fetch");
  }
  const hash = cid.replace(/^ipfs:\/\//, "");
  const res = await fetch(`${gateway}${hash}`);
  if (!res.ok) {
    throw new Error(`IPFS fetch failed: ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}
