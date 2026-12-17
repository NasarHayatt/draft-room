"""Compress and encrypt a model JSON file into a portable JSON envelope."""
import base64
import gzip
import json
import os
import pathlib
import sys

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC


ITERATIONS = 310000


def encode(value):
    return base64.b64encode(value).decode("ascii")


def encrypt(plaintext, password):
    salt = os.urandom(16)
    iv = os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt,
                     iterations=ITERATIONS).derive(password.encode("utf-8"))
    ciphertext = AESGCM(key).encrypt(iv, gzip.compress(plaintext), None)
    return {
        "v": 1,
        "kdf": "pbkdf2-sha256",
        "iter": ITERATIONS,
        "salt": encode(salt),
        "iv": encode(iv),
        "ct": encode(ciphertext),
    }


def main():
    if len(sys.argv) != 4:
        print("Usage: python pipeline/encrypt_model.py <input model.json> <output model.enc> <password>",
              file=sys.stderr)
        return 2

    try:
        plaintext = pathlib.Path(sys.argv[1]).read_bytes()
        envelope = encrypt(plaintext, sys.argv[3])
        pathlib.Path(sys.argv[2]).write_text(json.dumps(envelope), encoding="utf-8")
    except (OSError, UnicodeError):
        print("Unable to encrypt model file.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())