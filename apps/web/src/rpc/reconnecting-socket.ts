// One WebSocket per client, kept open: when it closes, a new one opens after a
// backoff. oRPC's WebSocket link holds this object for its whole life, so it
// forwards `open`, `message` and `close` from whichever socket is current.

const { CONNECTING, OPEN } = WebSocket;

/** How long a socket may take to connect: on a dead network it would for minutes. */
const connectMs = 10_000;

export class ReconnectingSocket extends EventTarget {
  readonly #url: string;
  #socket: WebSocket | null = null;
  #failures = 0;
  #closed = false;
  /** The time limit of a socket that connects, or the wait for the next one. */
  #timer: ReturnType<typeof setTimeout> | undefined;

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
    clearTimeout(this.#timer);
    this.#socket?.close();
  }

  /** Gives up on the current socket. A dead network never delivers its goodbye, so nothing waits for it. */
  drop(): void {
    const socket = this.#socket;
    socket?.close();
    if (socket) this.#lost(new CloseEvent("close"));
  }

  /** Connects anew at once, unless it is connected: the network is there again. */
  tryNow(): void {
    if (this.#closed || this.#socket?.readyState === OPEN) return;
    this.drop();
    this.#failures = 0;
    this.#connect();
  }

  #connect(): void {
    clearTimeout(this.#timer);
    // It never opened, so there is nothing to say of its end: what waits for `open` waits on.
    this.#timer = setTimeout(() => {
      this.#socket?.close();
      this.#connectLater();
    }, connectMs);
    const socket = new WebSocket(this.#url);
    socket.binaryType = "arraybuffer";
    this.#socket = socket;
    // One given up may still say something.
    const isCurrent = () => this.#socket === socket;
    socket.addEventListener("open", () => {
      if (!isCurrent()) return;
      clearTimeout(this.#timer);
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
    this.#connectLater();
  }

  #connectLater(): void {
    clearTimeout(this.#timer);
    this.#socket = null;
    if (this.#closed) return;
    const delay = Math.min(250 * 2 ** this.#failures, 5000);
    this.#failures += 1;
    this.#timer = setTimeout(() => this.#connect(), delay);
  }
}
