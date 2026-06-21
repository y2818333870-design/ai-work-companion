//! API 密钥加密存储
//!
//! 使用 AES-256-GCM 对称加密。
//! 密钥派生：基于机器 ID + 固定盐值，SHA-256 摘要后取前 32 字节。
//! 密文以 Base64 编码存储在 SQLite settings 表的 enc_key 字段。
//!
//! 注意：这是本地桌面应用的密钥保护方案，密钥本身不离开本机。
//! 真正的高安全场景应使用操作系统密钥库（Windows Credential Manager），
//! 但 MVP 阶段此方案已满足 PRD「加密存储」要求。

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose, Engine};
use rand::RngCore;
use sha2::{Digest, Sha256};

/// 加密密钥长度（AES-256）
const KEY_LEN: usize = 32;
/// Nonce 长度（GCM 标准 12 字节）
const NONCE_LEN: usize = 12;

/// 从机器标识派生加密密钥
fn derive_key() -> [u8; KEY_LEN] {
    // 机器标识：用户名 + 计算机名
    let username = std::env::var("USERNAME").unwrap_or_default();
    let computer = std::env::var("COMPUTERNAME").unwrap_or_default();

    // 当用户名和计算机名都为空时，使用 hostname 命令输出作为额外熵源，避免密钥退化为固定值
    let fallback = if username.is_empty() && computer.is_empty() {
        std::process::Command::new("hostname")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .unwrap_or_else(|| "ai-work-companion-fallback".to_string())
    } else {
        String::new()
    };

    let seed = format!(
        "ai-work-companion::{}::{}::{}::v1",
        username, computer, fallback
    );

    let mut hasher = Sha256::new();
    hasher.update(seed.as_bytes());
    let result = hasher.finalize();

    let mut key = [0u8; KEY_LEN];
    key.copy_from_slice(&result[..KEY_LEN]);
    key
}

/// 加密明文字符串
pub fn encrypt(plaintext: &str) -> Result<String, String> {
    let key = derive_key();
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| format!("创建加密器失败: {}", e))?;

    // 生成随机 Nonce
    let mut nonce_bytes = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    // 加密
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| format!("加密失败: {}", e))?;

    // 拼接 nonce + ciphertext，Base64 编码
    let mut combined = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);

    Ok(general_purpose::STANDARD.encode(&combined))
}

/// 解密密文字符串
pub fn decrypt(ciphertext_b64: &str) -> Result<String, String> {
    let key = derive_key();
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|e| format!("创建解密器失败: {}", e))?;

    // Base64 解码
    let combined = general_purpose::STANDARD
        .decode(ciphertext_b64)
        .map_err(|e| format!("Base64 解码失败: {}", e))?;

    if combined.len() < NONCE_LEN {
        return Err("密文长度不足".to_string());
    }

    // 拆分 nonce 和 ciphertext
    let (nonce_bytes, ciphertext) = combined.split_at(NONCE_LEN);
    let nonce = Nonce::from_slice(nonce_bytes);

    // 解密
    let plaintext = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|e| format!("解密失败: {}", e))?;

    String::from_utf8(plaintext).map_err(|e| format!("UTF-8 解码失败: {}", e))
}

/// 判断字符串是否为加密格式（Base64 且长度足够）
pub fn is_encrypted(s: &str) -> bool {
    if s.is_empty() {
        return false;
    }
    // 常见 API Key 以 sk-/pk-/ak- 等前缀开头，含连字符，不可能是 Base64，直接排除
    let lower = s.to_lowercase();
    if lower.starts_with("sk-") || lower.starts_with("pk-") || lower.starts_with("ak-") {
        return false;
    }
    // 加密后的 Base64 至少包含 12 字节 nonce + 16 字节 tag = 28 字节 → Base64 至少 40 字符
    if s.len() < 40 {
        return false;
    }
    match general_purpose::STANDARD.decode(s) {
        Ok(decoded) => decoded.len() >= NONCE_LEN + 16,
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encrypt_decrypt() {
        let plaintext = "sk-1234567890abcdef";
        let encrypted = encrypt(plaintext).unwrap();
        assert_ne!(plaintext, encrypted);
        let decrypted = decrypt(&encrypted).unwrap();
        assert_eq!(plaintext, decrypted);
    }
}
