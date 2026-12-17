import base64
import gzip
import json
import pathlib
import subprocess
import sys
import tempfile

import pytest
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC


SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "pipeline" / "encrypt_model.py"
PASSWORD = "synthetic-password-☃"
PLAINTEXT = '{"model": "synthetic", "weights": [1, 2.5]}\n'.encode("utf-8")


@pytest.fixture
def model_dir():
    with tempfile.TemporaryDirectory(prefix="tmp-encryption-", dir=SCRIPT.parent.parent / "tests") as directory:
        yield pathlib.Path(directory)


def run_cli(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8")


def decrypt(envelope, password):
    salt = base64.b64decode(envelope["salt"], validate=True)
    iv = base64.b64decode(envelope["iv"], validate=True)
    ciphertext = base64.b64decode(envelope["ct"], validate=True)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt,
                     iterations=310000).derive(password.encode("utf-8"))
    return gzip.decompress(AESGCM(key).decrypt(iv, ciphertext, None))


def test_cli_roundtrip_and_random_parameters(model_dir):
    source = model_dir / "model.json"
    source.write_bytes(PLAINTEXT)
    envelopes = []
    for index in range(2):
        output = model_dir / f"model-{index}.enc"
        result = run_cli(source, output, PASSWORD)

        assert result.returncode == 0, result.stderr
        assert PASSWORD not in result.stdout + result.stderr
        assert PLAINTEXT.decode("utf-8") not in result.stdout + result.stderr
        envelope = json.loads(output.read_text(encoding="utf-8"))
        assert set(envelope) == {"v", "kdf", "iter", "salt", "iv", "ct"}
        assert envelope["v"] == 1
        assert envelope["kdf"] == "pbkdf2-sha256"
        assert envelope["iter"] == 310000
        assert len(base64.b64decode(envelope["salt"], validate=True)) == 16
        assert len(base64.b64decode(envelope["iv"], validate=True)) == 12
        assert decrypt(envelope, PASSWORD) == PLAINTEXT
        envelopes.append(envelope)

    assert envelopes[0]["salt"] != envelopes[1]["salt"]
    assert envelopes[0]["iv"] != envelopes[1]["iv"]
    assert envelopes[0]["ct"] != envelopes[1]["ct"]


def test_wrong_password_and_tampering_fail_authentication(model_dir):
    source = model_dir / "model.json"
    output = model_dir / "model.enc"
    source.write_bytes(PLAINTEXT)
    result = run_cli(source, output, PASSWORD)
    assert result.returncode == 0, result.stderr
    envelope = json.loads(output.read_text(encoding="utf-8"))

    with pytest.raises(InvalidTag):
        decrypt(envelope, "wrong-password")

    ciphertext = bytearray(base64.b64decode(envelope["ct"], validate=True))
    ciphertext[0] ^= 1
    envelope["ct"] = base64.b64encode(ciphertext).decode("ascii")
    with pytest.raises(InvalidTag):
        decrypt(envelope, PASSWORD)


def test_cli_failure_does_not_echo_arguments(model_dir):
    result = run_cli(model_dir / "missing.json", model_dir / "model.enc", PASSWORD)
    assert result.returncode != 0
    assert PASSWORD not in result.stdout + result.stderr
    assert PLAINTEXT.decode("utf-8") not in result.stdout + result.stderr

    result = run_cli("input.json", "output.enc", PASSWORD, PLAINTEXT.decode("utf-8"))
    assert result.returncode != 0
    assert PASSWORD not in result.stdout + result.stderr
    assert PLAINTEXT.decode("utf-8") not in result.stdout + result.stderr