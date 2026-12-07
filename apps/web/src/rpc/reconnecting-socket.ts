// One WebSocket per client (docs/decisions/one-wire.md), kept open: when it
// closes, a new one opens after a backoff. oRPC's WebSocket link holds this
// object for its whole life, so it forwards `open`, `message` and `close` from
// whichever socket is current.

const CONNECTING = WebSocket.CONNECTING;

export class ReconnectingSocket extends EventTarget {
  readonly #url: string;
  #socket: WebSocket | null = null;
  #failures = 0;
  #closed = false;

  constructor(url: string) {
    super();
    this.#url = url;
    this.#connect();
  }

  /** CONNECTING while waiting to reconnect, so oRPC's sends wait for `open`. */
  get readyState(): WebSocket["readyState"] {
    return this.#socket?.readyState ?? CONNECTING;
  }

  send(data: Parameters<WebSocket["send"]>[0]): void {
    if (!this.#socket) throw new Error("WebSocket is not open");
    this.#socket.send(data);
  }

  close(): void {
    this.#closed = true;
    this.#socket?.close();
  }

  #connect(): void {
    const socket = new WebSocket(this.#url);
    socket.binaryType = "arraybuffer";
    this.#socket = socket;
    socket.addEventListener("open", () => {
      this.#failures = 0;
      this.dispatchEvent(new Event("open"));
    });
    socket.addEventListener("message", (event) => {
      this.dispatchEvent(new MessageEvent("message", { data: event.data }));
    });
    socket.addEventListener("close", (event) => {
      this.#socket = null;
      this.dispatchEvent(new CloseEvent("close", { code: event.code, reason: event.reason }));
      if (this.#closed) return;
      const delay = Math.min(250 * 2 ** this.#failures, 5000);
      this.#failures += 1;
      setTimeout(() => this.#connect(), delay);
    });
  }
}
