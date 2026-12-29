// One WebSocket per client, kept open: when it closes, a new one opens after a
// backoff. oRPC's WebSocket link holds this object for its whole life, so it
// forwards `open`, `message` and `close` from whichever socket is current.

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

  /** Gives up on the current socket. A dead network never delivers its goodbye, so nothing waits for it. */
  drop(): void {
    const socket = this.#socket;
    socket?.close();
    if (socket) this.#lost(new CloseEvent("close"));
  }

  #connect(): void {
    const socket = new WebSocket(this.#url);
    socket.binaryType = "arraybuffer";
    this.#socket = socket;
    // One given up may still say something.
    const isCurrent = () => this.#socket === socket;
    socket.addEventListener("open", () => {
      if (!isCurrent()) return;
      this.#failures = 0;
      this.dispatchEvent(new Event("open"));
    });
    socket.addEventListener("message", (event) => {
      if (!isCurrent()) return;
      this.dispatchEvent(new MessageEvent("message", { data: event.data }));
    });
    socket.addEventListener("close", (event) => {
      if (isCurrent())
        this.#lost(new CloseEvent("close", { code: event.code, reason: event.reason }));
    });
  }

  #lost(event: CloseEvent): void {
    this.#socket = null;
    this.dispatchEvent(event);
    if (this.#closed) return;
    const delay = Math.min(250 * 2 ** this.#failures, 5000);
    this.#failures += 1;
    setTimeout(() => this.#connect(), delay);
  }
}
