import { describe, expect, it, vi } from "vitest";
import { deliverOne, MAX_FAILURES, rowAction, type Device, type Transport } from "./send";

const device: Device = {
  id: "d1",
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  p256dh: "k".repeat(30),
  auth: "a".repeat(10),
};

function failWith(statusCode?: number) {
  return Object.assign(new Error("push failed"), statusCode === undefined ? {} : { statusCode });
}

describe("deliverOne", () => {
  it("accepted: sent", async () => {
    const t = vi.fn<Transport>().mockResolvedValue(201);
    expect(await deliverOne(device, "{}", t)).toEqual({ outcome: "sent", status: 201 });
    expect(t).toHaveBeenCalledTimes(1);
  });

  it("404 or 410: the device is gone, no retry", async () => {
    for (const code of [404, 410]) {
      const t = vi.fn<Transport>().mockRejectedValue(failWith(code));
      expect(await deliverOne(device, "{}", t)).toEqual({ outcome: "gone", status: code });
      expect(t).toHaveBeenCalledTimes(1);
    }
  });

  it("a 5xx is tried once more and can then succeed", async () => {
    const t = vi.fn<Transport>().mockRejectedValueOnce(failWith(503)).mockResolvedValueOnce(201);
    expect(await deliverOne(device, "{}", t)).toEqual({ outcome: "sent", status: 201 });
    expect(t).toHaveBeenCalledTimes(2);
  });

  it("a timeout twice: failed after exactly two tries", async () => {
    const t = vi.fn<Transport>().mockRejectedValue(failWith());
    expect(await deliverOne(device, "{}", t)).toEqual({ outcome: "failed", status: null });
    expect(t).toHaveBeenCalledTimes(2);
  });

  it("a 4xx other than 404/410: failed, no retry", async () => {
    const t = vi.fn<Transport>().mockRejectedValue(failWith(400));
    expect(await deliverOne(device, "{}", t)).toEqual({ outcome: "failed", status: 400 });
    expect(t).toHaveBeenCalledTimes(1);
  });

  it("not a push service: refused without any request", async () => {
    const t = vi.fn<Transport>();
    const bad = { ...device, endpoint: "https://169.254.169.254/latest/meta-data" };
    expect(await deliverOne(bad, "{}", t)).toEqual({ outcome: "refused", status: null });
    expect(t).not.toHaveBeenCalled();
  });
});

describe("rowAction", () => {
  it("a send that worked keeps the device and resets its failures", () => {
    expect(rowAction("sent", 3)).toBe("touch");
  });
  it("a device that's gone, or isn't a push service, is deleted", () => {
    expect(rowAction("gone", 0)).toBe("delete");
    expect(rowAction("refused", 0)).toBe("delete");
  });
  it("a failure counts, and the fifth in a row deletes the device", () => {
    expect(rowAction("failed", 0)).toBe("count");
    expect(rowAction("failed", MAX_FAILURES - 2)).toBe("count");
    expect(rowAction("failed", MAX_FAILURES - 1)).toBe("delete");
    expect(MAX_FAILURES).toBe(5);
  });
});
