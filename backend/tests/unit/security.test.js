const request = require("supertest");
const app = require("../../app");
const { createRateLimiter, buildCorsOptions } = require("../../middleware/security");

describe("Security headers, CORS, and rate limiting middleware", () => {
  afterEach(() => {
    delete process.env.FORCE_RATE_LIMIT;
    delete process.env.CORS_ORIGINS;
  });

  it("attaches security headers and removes X-Powered-By", async () => {
    const res = await request(app).get("/api/health");
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("enforces sliding-window rate limits with HTTP 429 and Retry-After", () => {
    process.env.FORCE_RATE_LIMIT = "1";
    const limiter = createRateLimiter({
      windowMs: 60000,
      max: 2,
      keyPrefix: "unit",
      message: "Limit reached",
    });

    const mockRes = () => {
      const headers = {};
      return {
        headers,
        statusCode: 200,
        body: null,
        setHeader: (k, v) => { headers[k] = v; },
        status: function (code) { this.statusCode = code; return this; },
        json: function (payload) { this.body = payload; return this; },
      };
    };

    const req = { ip: "10.0.0.1", headers: {} };
    const next = jest.fn();

    limiter(req, mockRes(), next);
    limiter(req, mockRes(), next);
    expect(next).toHaveBeenCalledTimes(2);

    const thirdRes = mockRes();
    limiter(req, thirdRes, next);
    expect(thirdRes.statusCode).toBe(429);
    expect(thirdRes.body).toEqual({ success: false, message: "Limit reached" });
    expect(Number(thirdRes.headers["Retry-After"])).toBeGreaterThan(0);
  });

  it("validates allowed CORS origins and rejects unknown origins", () => {
    process.env.CORS_ORIGINS = "https://shop.example.com";
    const corsOpts = buildCorsOptions();

    const allowedCb = jest.fn();
    corsOpts.origin("https://shop.example.com", allowedCb);
    expect(allowedCb).toHaveBeenCalledWith(null, true);

    const blockedCb = jest.fn();
    corsOpts.origin("https://evil.example.net", blockedCb);
    expect(blockedCb.mock.calls[0][0]).toBeInstanceOf(Error);
  });
});
