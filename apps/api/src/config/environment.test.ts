import assert from "node:assert/strict";
import test from "node:test";
import {
  isSecureProductionOrigin,
  isMongoUriTlsEnabled,
  validateApiEnvironment,
} from "./environment.ts";

test("production auth origins require HTTPS and reject loopback hosts", () => {
  assert.equal(isSecureProductionOrigin("https://api.feastora.example"), true);
  assert.equal(isSecureProductionOrigin("http://api.feastora.example"), false);
  assert.equal(isSecureProductionOrigin("https://localhost:5000"), false);
  assert.equal(isSecureProductionOrigin("https://127.0.0.1:5000"), false);
  assert.equal(isSecureProductionOrigin("https://[::1]:5000"), false);
  assert.equal(isSecureProductionOrigin("https://api.feastora.example/"), true);
});

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const original: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    original[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }
  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

function productionEnv(mongoUri: string): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    MONGODB_URI: mongoUri,
    BETTER_AUTH_SECRET: "a".repeat(32),
    BETTER_AUTH_URL: "https://api.feastora.example",
    WEB_ORIGIN: "https://web.feastora.example",
  };
}

function devEnv(mongoUri: string): Record<string, string | undefined> {
  return {
    NODE_ENV: "development",
    MONGODB_URI: mongoUri,
    BETTER_AUTH_SECRET: "a".repeat(32),
  };
}

function testEnv(mongoUri: string): Record<string, string | undefined> {
  return {
    NODE_ENV: "test",
    MONGODB_URI: mongoUri,
    BETTER_AUTH_SECRET: "a".repeat(32),
  };
}

// --- isMongoUriTlsEnabled unit tests ---

test("isMongoUriTlsEnabled: SRV URI defaults to TLS enabled", () => {
  const result = isMongoUriTlsEnabled("mongodb+srv://cluster.example.com/db");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: SRV URI with tls=true is TLS enabled", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb+srv://cluster.example.com/db?tls=true",
  );
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: SRV URI with ssl=true is TLS enabled", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb+srv://cluster.example.com/db?ssl=true",
  );
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: case-insensitive tls key", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?TLS=true");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: case-insensitive ssl key", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?SSL=true");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: standard URI without tls defaults to TLS disabled", () => {
  const result = isMongoUriTlsEnabled("mongodb://127.0.0.1:27017/caterpro");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, false);
});

test("isMongoUriTlsEnabled: mongodb:// with tls=true is TLS enabled", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?tls=true");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: mongodb:// with ssl=true is TLS enabled", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?ssl=true");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: agreeing tls and ssl true", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?tls=true&ssl=true");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, true);
});

test("isMongoUriTlsEnabled: agreeing tls and ssl false", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?tls=false&ssl=false");
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, false);
});

test("isMongoUriTlsEnabled: mongodb+srv with tls=false is disabled", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb+srv://cluster.example.com/db?tls=false",
  );
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, false);
});

test("isMongoUriTlsEnabled: mongodb+srv with ssl=false is disabled", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb+srv://cluster.example.com/db?ssl=false",
  );
  assert.equal((result as { tlsEnabled: boolean }).tlsEnabled, false);
});

test("isMongoUriTlsEnabled: conflicting tls/ssl returns error", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb://host:27017/db?tls=true&ssl=false",
  );
  const errResult = result as { error: string };
  assert.equal(
    errResult.error,
    'All values of tls/ssl must be the same',
  );
});

test("isMongoUriTlsEnabled: conflicting ssl/tls returns error", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb+srv://cluster.example.com/db?tls=false&ssl=true",
  );
  const errResult = result as { error: string };
  assert.equal(
    errResult.error,
    'All values of tls/ssl must be the same',
  );
});

test("isMongoUriTlsEnabled: invalid boolean value returns error", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?tls=yes");
  const errResult = result as { error: string };
  assert.equal(errResult.error, 'tls/ssl must be "true" or "false"');
});

test("isMongoUriTlsEnabled: empty boolean value returns error", () => {
  const result = isMongoUriTlsEnabled("mongodb://host:27017/db?tls=");
  const errResult = result as { error: string };
  assert.equal(errResult.error, 'tls/ssl must be "true" or "false"');
});

test("isMongoUriTlsEnabled: bad scheme returns error", () => {
  const result = isMongoUriTlsEnabled("not-a-valid-uri");
  const errResult = result as { error: string };
  assert.ok(errResult.error);
});

test("isMongoUriTlsEnabled: http scheme returns error", () => {
  const result = isMongoUriTlsEnabled("http://host:27017/db");
  const errResult = result as { error: string };
  assert.ok(errResult.error);
});

test("isMongoUriTlsEnabled: no host returns error", () => {
  const result = isMongoUriTlsEnabled("mongodb://");
  const errResult = result as { error: string };
  assert.ok(errResult.error);
});

test("isMongoUriTlsEnabled: empty string returns error", () => {
  const result = isMongoUriTlsEnabled("");
  const errResult = result as { error: string };
  assert.equal(errResult.error, "MONGODB_URI is required");
});

test("isMongoUriTlsEnabled: error message does not include URI", () => {
  const result = isMongoUriTlsEnabled(
    "mongodb://user:pass@host:27017/db?tls=yes",
  );
  const errResult = result as { error: string };
  assert.equal(errResult.error, 'tls/ssl must be "true" or "false"');
  assert.ok(!errResult.error.includes("user"));
  assert.ok(!errResult.error.includes("pass"));
  assert.ok(!errResult.error.includes("host"));
});

// --- validateApiEnvironment integration tests ---

test("validateApiEnvironment: production rejects plaintext mongodb:// URI", () => {
  withEnv(productionEnv("mongodb://127.0.0.1:27017/caterpro"), () => {
    assert.throws(() => validateApiEnvironment(), /must use TLS in production/);
  });
});

test("validateApiEnvironment: production accepts mongodb+srv URI", () => {
  withEnv(
    productionEnv("mongodb+srv://cluster.example.com/caterpro"),
    () => {
      assert.doesNotThrow(() => validateApiEnvironment());
    },
  );
});

test("validateApiEnvironment: production accepts mongodb:// with tls=true", () => {
  withEnv(
    productionEnv("mongodb://host:27017/db?tls=true"),
    () => {
      assert.doesNotThrow(() => validateApiEnvironment());
    },
  );
});

test("validateApiEnvironment: production accepts mongodb:// with ssl=true", () => {
  withEnv(
    productionEnv("mongodb://host:27017/db?ssl=true"),
    () => {
      assert.doesNotThrow(() => validateApiEnvironment());
    },
  );
});

test("validateApiEnvironment: production rejects conflicting tls/ssl", () => {
  withEnv(
    productionEnv("mongodb://host:27017/db?tls=true&ssl=false"),
    () => {
      assert.throws(() => validateApiEnvironment(), /MONGODB_URI/);
    },
  );
});

test("validateApiEnvironment: production rejects malformed URI", () => {
  withEnv(productionEnv("not-a-valid-uri"), () => {
    assert.throws(() => validateApiEnvironment(), /MONGODB_URI/);
  });
});

test("validateApiEnvironment: production error does not include URI", () => {
  withEnv(
    productionEnv("mongodb://user:pass@host:27017/db"),
    () => {
      try {
        validateApiEnvironment();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        assert.ok(!message.includes("user"));
        assert.ok(!message.includes("pass"));
        assert.ok(!message.includes("host"));
        return;
      }
      assert.fail("validateApiEnvironment should have thrown");
    },
  );
});

test("validateApiEnvironment: production accepts public HTTPS origin plus explicit localhost origin", () => {
  withEnv(
    {
      ...productionEnv("mongodb+srv://cluster.example.com/caterpro"),
      WEB_ORIGIN:
        "https://feastora-web-alpha.vercel.app,http://localhost:3000",
    },
    () => {
      assert.doesNotThrow(() => validateApiEnvironment());
    },
  );
});

test("validateApiEnvironment: production rejects localhost-only WEB_ORIGIN", () => {
  withEnv(
    {
      ...productionEnv("mongodb+srv://cluster.example.com/caterpro"),
      WEB_ORIGIN: "http://localhost:3000",
    },
    () => {
      assert.throws(
        () => validateApiEnvironment(),
        /WEB_ORIGIN must contain at least one public HTTPS origin/,
      );
    },
  );
});

test("validateApiEnvironment: production rejects plain HTTP non-loopback WEB_ORIGIN entries", () => {
  withEnv(
    {
      ...productionEnv("mongodb+srv://cluster.example.com/caterpro"),
      WEB_ORIGIN:
        "https://feastora-web-alpha.vercel.app,http://web.feastora.example",
    },
    () => {
      assert.throws(
        () => validateApiEnvironment(),
        /non-loopback origins must be public HTTPS origins/,
      );
    },
  );
});

test("validateApiEnvironment: development allows plaintext mongodb:// URI", () => {
  withEnv(devEnv("mongodb://127.0.0.1:27017/caterpro"), () => {
    assert.doesNotThrow(() => validateApiEnvironment());
  });
});

test("validateApiEnvironment: test allows plaintext mongodb:// URI", () => {
  withEnv(testEnv("mongodb://127.0.0.1:27017/caterpro"), () => {
    assert.doesNotThrow(() => validateApiEnvironment());
  });
});

test("validateApiEnvironment: missing MONGODB_URI still reports required error", () => {
  withEnv(
    {
      NODE_ENV: "production",
      BETTER_AUTH_SECRET: "a".repeat(32),
      BETTER_AUTH_URL: "https://api.feastora.example",
      WEB_ORIGIN: "https://web.feastora.example",
    },
    () => {
      assert.throws(() => validateApiEnvironment(), /MONGODB_URI is required/);
    },
  );
});
