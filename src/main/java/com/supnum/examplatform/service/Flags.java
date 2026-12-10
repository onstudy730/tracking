package com.supnum.examplatform.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;

/** Hashes and compares CTF flags without ever persisting the plaintext flag. */
public final class Flags {

    private static final SecureRandom RANDOM = new SecureRandom();

    private Flags() {
    }

    public static String newSalt() {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        return HexFormat.of().formatHex(bytes);
    }

    public static String hash(String salt, String flag, boolean caseSensitive) {
        String value = caseSensitive ? flag.strip() : flag.strip().toLowerCase(java.util.Locale.ROOT);
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest((salt + ":" + value).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    public static boolean matches(String salt, String storedHash, String candidate, boolean caseSensitive) {
        if (salt == null || storedHash == null || candidate == null) return false;
        return MessageDigest.isEqual(storedHash.getBytes(StandardCharsets.UTF_8),
                hash(salt, candidate, caseSensitive).getBytes(StandardCharsets.UTF_8));
    }
}
