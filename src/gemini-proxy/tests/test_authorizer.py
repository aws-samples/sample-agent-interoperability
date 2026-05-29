"""Tests for the API Gateway custom authorizer."""

import json
import os
import time
from unittest.mock import patch, MagicMock

import jwt as pyjwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

# Set env vars before importing authorizer
os.environ["COGNITO_REGION"] = "eu-west-1"
os.environ["COGNITO_USER_POOL_ID"] = "eu-west-1_TEST"
os.environ["COGNITO_ALLOWED_CLIENT_IDS"] = "client-a,client-b"

from authorizer import handler

METHOD_ARN = "arn:aws:execute-api:eu-west-1:123456789:api-id/prod/POST/"


@pytest.fixture(autouse=True)
def reset_jwks_client():
    """Reset the cached JWKS client between tests."""
    import authorizer
    authorizer._jwks_client = None
    yield
    authorizer._jwks_client = None


@pytest.fixture
def rsa_keypair():
    """Generate an RSA keypair for signing test JWTs."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    return private_key, public_key


@pytest.fixture
def make_token(rsa_keypair):
    """Factory for creating signed JWTs."""
    private_key, _ = rsa_keypair

    def _make(claims=None, headers=None):
        default_claims = {
            "sub": "test-sub-123",
            "email": "user@example.com",
            "cognito:username": "testuser",
            "iss": "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_TEST",
            "client_id": "client-a",
            "exp": int(time.time()) + 3600,
            "iat": int(time.time()),
        }
        if claims:
            default_claims.update(claims)
        return pyjwt.encode(
            default_claims, private_key, algorithm="RS256",
            headers=headers or {"kid": "test-kid"},
        )

    return _make


@pytest.fixture
def mock_jwks(rsa_keypair):
    """Mock the JWKS client to return our test public key."""
    _, public_key = rsa_keypair
    mock_key = MagicMock()
    mock_key.key = public_key
    with patch("authorizer.PyJWKClient") as mock_cls:
        instance = MagicMock()
        instance.get_signing_key_from_jwt.return_value = mock_key
        mock_cls.return_value = instance
        yield instance


def test_valid_cognito_jwt(make_token, mock_jwks):
    result = handler(
        {"authorizationToken": f"Bearer {make_token()}", "methodArn": METHOD_ARN},
        None,
    )
    assert result["policyDocument"]["Statement"][0]["Effect"] == "Allow"
    assert result["context"]["email"] == "user@example.com"
    assert result["context"]["tokenType"] == "cognito_jwt"


def test_wrong_issuer(make_token, mock_jwks):
    mock_jwks.get_signing_key_from_jwt.side_effect = pyjwt.InvalidTokenError("bad issuer")
    with patch("authorizer.urllib.request.urlopen", side_effect=Exception("mock fail")):
        with pytest.raises(Exception, match="Unauthorized"):
            handler(
                {"authorizationToken": f"Bearer {make_token()}", "methodArn": METHOD_ARN},
                None,
            )


def test_wrong_client_id(make_token, mock_jwks):
    token = make_token(claims={"client_id": "unknown-client"})
    with patch("authorizer.urllib.request.urlopen", side_effect=Exception("mock fail")):
        with pytest.raises(Exception, match="Unauthorized"):
            handler(
                {"authorizationToken": f"Bearer {token}", "methodArn": METHOD_ARN},
                None,
            )


def test_expired_token(make_token, mock_jwks):
    mock_jwks.get_signing_key_from_jwt.side_effect = pyjwt.ExpiredSignatureError("expired")
    with patch("authorizer.urllib.request.urlopen", side_effect=Exception("mock fail")):
        with pytest.raises(Exception, match="Unauthorized"):
            handler(
                {"authorizationToken": f"Bearer {make_token()}", "methodArn": METHOD_ARN},
                None,
            )


def test_google_opaque_token():
    mock_response = MagicMock()
    mock_response.__enter__ = lambda s: s
    mock_response.__exit__ = MagicMock(return_value=False)
    mock_response.read.return_value = json.dumps(
        {"email": "google@example.com", "sub": "g-sub"},
    ).encode()

    with patch("authorizer.urllib.request.urlopen", return_value=mock_response):
        result = handler(
            {"authorizationToken": "Bearer ya29.opaque-token", "methodArn": METHOD_ARN},
            None,
        )
    assert result["context"]["email"] == "google@example.com"
    assert result["context"]["tokenType"] == "google_access_token"


def test_no_bearer_token():
    with pytest.raises(Exception, match="Unauthorized"):
        handler({"authorizationToken": "not-bearer", "methodArn": METHOD_ARN}, None)
