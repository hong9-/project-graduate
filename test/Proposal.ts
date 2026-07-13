import { expect } from "chai";
import { randomBytes } from "crypto";
import { keccak256 } from "ethers";

import { decryptProposal, encryptProposal, verifyProposal } from "../client/proposal";

describe("client/proposal (AES-256-GCM, ADR-003)", function () {
  const pdf = Buffer.from("fake pdf bytes for the proposal document ".repeat(100));

  it("round-trips: encrypt -> decrypt recovers the original", function () {
    const { payload, key } = encryptProposal(pdf);
    expect(decryptProposal(payload, key).equals(pdf)).to.eq(true);
  });

  it("commits to the ORIGINAL bytes: hash matches pre-encryption content", function () {
    const { proposalHash } = encryptProposal(pdf);
    expect(proposalHash).to.eq(keccak256(pdf));
    expect(verifyProposal(pdf, proposalHash)).to.eq(true);
    expect(verifyProposal(Buffer.concat([pdf, Buffer.from("x")]), proposalHash)).to.eq(false);
  });

  it("payload layout is iv(12) + ciphertext + tag(16) per data-model §5", function () {
    const { payload } = encryptProposal(pdf);
    expect(payload.length).to.eq(12 + pdf.length + 16);
  });

  it("tampered ciphertext is rejected (GCM auth tag)", function () {
    const { payload, key } = encryptProposal(pdf);
    const tampered = Buffer.from(payload);
    tampered[20] ^= 0xff; // flip a ciphertext bit
    expect(() => decryptProposal(tampered, key)).to.throw();
  });

  it("wrong key is rejected", function () {
    const { payload } = encryptProposal(pdf);
    expect(() => decryptProposal(payload, randomBytes(32))).to.throw();
  });

  it("distinct encryptions of the same document differ (fresh key/iv)", function () {
    const a = encryptProposal(pdf);
    const b = encryptProposal(pdf);
    expect(a.payload.equals(b.payload)).to.eq(false);
    expect(a.proposalHash).to.eq(b.proposalHash); // but the commitment is identical
  });
});
