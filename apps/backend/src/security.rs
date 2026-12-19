use crate::error::{AppError, AppResult};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use shared_types::JoinTicketPayload;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtClaims {
    pub sub: u64,
    pub username: String,
    pub role: String,
    pub exp: usize,
    pub iat: usize,
}

pub fn hash_password(plain: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(plain.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("Password hash failed: {e}")))
}

pub fn verify_password(plain: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

pub fn issue_jwt(user_id: u64, username: &str, role: &str, secret: &str) -> AppResult<String> {
    let now = Utc::now();
    let exp = (now + Duration::days(7)).timestamp() as usize;
    let claims = JwtClaims {
        sub: user_id,
        username: username.to_string(),
        role: role.to_string(),
        iat: now.timestamp() as usize,
        exp,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT encode failed: {e}")))
}

pub fn verify_jwt(token: &str, secret: &str) -> AppResult<JwtClaims> {
    decode::<JwtClaims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )
    .map(|data| data.claims)
    .map_err(|_| AppError::Unauthorized("Invalid or expired session token".to_string()))
}

/// Signs a JoinTicketPayload using Ed25519.
/// Format: `<base64url(json_payload)>.<base64url(ed25519_sig)>`
pub fn sign_join_ticket(payload: &JoinTicketPayload, signing_key: &SigningKey) -> AppResult<String> {
    let json = serde_json::to_vec(payload)
        .map_err(|e| AppError::Internal(format!("Ticket serialize failed: {e}")))?;
    let payload_b64 = URL_SAFE_NO_PAD.encode(&json);
    let sig = signing_key.sign(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(sig.to_bytes());
    Ok(format!("{payload_b64}.{sig_b64}"))
}

/// Verifies an Ed25519-signed Join Ticket and returns the decoded payload.
pub fn verify_join_ticket(
    ticket: &str,
    signing_key: &SigningKey,
) -> AppResult<JoinTicketPayload> {
    let mut parts = ticket.split('.');
    let payload_b64 = parts
        .next()
        .ok_or_else(|| AppError::Unauthorized("Malformed join ticket".to_string()))?;
    let sig_b64 = parts
        .next()
        .ok_or_else(|| AppError::Unauthorized("Malformed join ticket signature".to_string()))?;
    if parts.next().is_some() {
        return Err(AppError::Unauthorized("Malformed join ticket segments".to_string()));
    }

    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| AppError::Unauthorized("Invalid ticket signature encoding".to_string()))?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| AppError::Unauthorized("Invalid ticket signature length".to_string()))?;
    let signature = Signature::from_bytes(&sig_arr);

    signing_key
        .verifying_key()
        .verify(payload_b64.as_bytes(), &signature)
        .map_err(|_| AppError::Unauthorized("Ticket cryptographic signature mismatch".to_string()))?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| AppError::Unauthorized("Invalid ticket payload encoding".to_string()))?;
    let payload: JoinTicketPayload = serde_json::from_slice(&payload_bytes)
        .map_err(|_| AppError::Unauthorized("Invalid ticket payload JSON".to_string()))?;

    let now = Utc::now().timestamp();
    if payload.expires_at < now {
        return Err(AppError::Unauthorized("Join ticket has expired".to_string()));
    }

    Ok(payload)
}
