//! DRAFT interface stub for the off-chain signed claim
//! (`docs/SIGNED-CLAIM-SPEC.md`). Compiled ONLY with `--features pq-claim`,
//! which is OFF by default. Not part of `#[program]`, not an Anchor account,
//! not in the IDL, and not called by any instruction.
//!
//! No signature algorithm is bundled. `verify_claim` always returns
//! `ClaimError::Unimplemented`. Nothing here is a security claim.

/// Total size of `ClaimBodyV1` in bytes.
pub const CLAIM_BODY_V1_LEN: usize = 196;
/// `magic` field value.
pub const CLAIM_MAGIC: [u8; 8] = *b"JTXCLAIM";
/// Domain-separation context string used by signers.
pub const CLAIM_CTX_V1: &[u8] = b"JETT-POA-CLAIM/v1";
/// Layout version implemented by this stub.
pub const CLAIM_VERSION_V1: u8 = 1;

/// Signature suite identifiers (spec §3).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum AlgId {
    Ed25519 = 0x01,
    MlDsa65 = 0x02,
    MlDsa87 = 0x03,
    HybridEd25519MlDsa87 = 0x10,
    HybridEd25519MlDsa65 = 0x11,
}

impl AlgId {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0x01 => Some(Self::Ed25519),
            0x02 => Some(Self::MlDsa65),
            0x03 => Some(Self::MlDsa87),
            0x10 => Some(Self::HybridEd25519MlDsa87),
            0x11 => Some(Self::HybridEd25519MlDsa65),
            _ => None,
        }
    }
}

/// Fixed-size signed body (spec §2). Integers are little-endian on the wire.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClaimBodyV1 {
    pub version: u8,
    pub alg_id: u8,
    pub flags: u16,
    pub tensor_hash: [u8; 32],
    pub biometric_proof_hash: [u8; 32],
    pub timestamp: i64,
    pub nonce: [u8; 16],
    pub subject: [u8; 32],
    pub handshake_id: [u8; 32],
    pub cluster_id: [u8; 32],
}

/// One signature entry in the envelope (spec §5).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClaimSignature {
    pub sig_alg: u8,
    pub key_id: [u8; 32],
    pub sig: Vec<u8>,
}

/// Body plus its signatures.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedClaim {
    pub body: ClaimBodyV1,
    pub signatures: Vec<ClaimSignature>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClaimError {
    /// Verification is intentionally not implemented in this draft.
    Unimplemented,
    BadLength,
    BadMagic,
    UnsupportedVersion,
    UnknownAlg,
    NonZeroFlags,
}

impl ClaimBodyV1 {
    /// Encode to the 196-byte wire layout.
    pub fn to_bytes(&self) -> [u8; CLAIM_BODY_V1_LEN] {
        let mut out = [0u8; CLAIM_BODY_V1_LEN];
        out[0..8].copy_from_slice(&CLAIM_MAGIC);
        out[8] = self.version;
        out[9] = self.alg_id;
        out[10..12].copy_from_slice(&self.flags.to_le_bytes());
        out[12..44].copy_from_slice(&self.tensor_hash);
        out[44..76].copy_from_slice(&self.biometric_proof_hash);
        out[76..84].copy_from_slice(&self.timestamp.to_le_bytes());
        out[84..100].copy_from_slice(&self.nonce);
        out[100..132].copy_from_slice(&self.subject);
        out[132..164].copy_from_slice(&self.handshake_id);
        out[164..196].copy_from_slice(&self.cluster_id);
        out
    }

    /// Decode and structurally validate (no signature check).
    pub fn from_bytes(b: &[u8]) -> Result<Self, ClaimError> {
        if b.len() != CLAIM_BODY_V1_LEN {
            return Err(ClaimError::BadLength);
        }
        if b[0..8] != CLAIM_MAGIC {
            return Err(ClaimError::BadMagic);
        }
        if b[8] != CLAIM_VERSION_V1 {
            return Err(ClaimError::UnsupportedVersion);
        }
        if AlgId::from_u8(b[9]).is_none() {
            return Err(ClaimError::UnknownAlg);
        }
        let flags = u16::from_le_bytes([b[10], b[11]]);
        if flags != 0 {
            return Err(ClaimError::NonZeroFlags);
        }
        let arr32 = |o: usize| {
            let mut a = [0u8; 32];
            a.copy_from_slice(&b[o..o + 32]);
            a
        };
        let mut nonce = [0u8; 16];
        nonce.copy_from_slice(&b[84..100]);
        let mut ts = [0u8; 8];
        ts.copy_from_slice(&b[76..84]);
        Ok(Self {
            version: b[8],
            alg_id: b[9],
            flags,
            tensor_hash: arr32(12),
            biometric_proof_hash: arr32(44),
            timestamp: i64::from_le_bytes(ts),
            nonce,
            subject: arr32(100),
            handshake_id: arr32(132),
            cluster_id: arr32(164),
        })
    }
}

/// Placeholder verifier. Always returns `Unimplemented`; it never accepts.
pub fn verify_claim(_claim: &SignedClaim) -> Result<(), ClaimError> {
    Err(ClaimError::Unimplemented)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> ClaimBodyV1 {
        ClaimBodyV1 {
            version: CLAIM_VERSION_V1,
            alg_id: AlgId::HybridEd25519MlDsa87 as u8,
            flags: 0,
            tensor_hash: [1; 32],
            biometric_proof_hash: [2; 32],
            timestamp: 1_765_000_000,
            nonce: [3; 16],
            subject: [4; 32],
            handshake_id: [5; 32],
            cluster_id: [6; 32],
        }
    }

    #[test]
    fn body_roundtrip_and_len() {
        let b = sample();
        let bytes = b.to_bytes();
        assert_eq!(bytes.len(), 196);
        assert_eq!(&bytes[0..8], b"JTXCLAIM");
        assert_eq!(ClaimBodyV1::from_bytes(&bytes).unwrap(), b);
    }

    #[test]
    fn rejects_bad_fields() {
        let mut bytes = sample().to_bytes();
        bytes[9] = 0x00;
        assert_eq!(ClaimBodyV1::from_bytes(&bytes), Err(ClaimError::UnknownAlg));
        let mut bytes = sample().to_bytes();
        bytes[10] = 1;
        assert_eq!(ClaimBodyV1::from_bytes(&bytes), Err(ClaimError::NonZeroFlags));
        assert_eq!(ClaimBodyV1::from_bytes(&[0u8; 10]), Err(ClaimError::BadLength));
    }

    #[test]
    fn verify_is_unimplemented() {
        let c = SignedClaim { body: sample(), signatures: vec![] };
        assert_eq!(verify_claim(&c), Err(ClaimError::Unimplemented));
    }
}
