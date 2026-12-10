const encoder = new TextEncoder();
const HEARTBEAT_MS = 25_000;

type InspectorEventKind = "schema" | "modules";

interface Client {
  controller: ReadableStreamDefaultController<Uint8Array>;
  timer: ReturnType<typeof setInterval>;
}

const clients = new Set<Client>();
let sequence = 0;

// Called by the watcher after a successful schema / mocks reload. Clients get a
// `reload` event and re-fetch status + introspection in the browser.
export function notifyInspectorReload(kind: InspectorEventKind): void {
  sequence += 1;
  const frame = encoder.encode(
    `event: reload\ndata: ${JSON.stringify({ seq: sequence, kind })}\n\n`,
  );
  for (const client of [...clients]) {
    try {
      client.controller.enqueue(frame);
    } catch {
      removeClient(client);
    }
  }
}

export function inspectorEventsResponse(request: Request): Response {
  let client: Client | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (client) removeClient(client);
        }
      }, HEARTBEAT_MS);

      client = { controller, timer };
      clients.add(client);
      controller.enqueue(
        encoder.encode(`retry: 1000\nevent: ready\ndata: ${JSON.stringify({ seq: sequence })}\n\n`),
      );
    },
    cancel() {
      if (client) removeClient(client);
    },
  });

  request.signal.addEventListener(
    "abort",
    () => {
      if (client) removeClient(client);
    },
    { once: true },
  );

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

export function closeInspectorEvents(): void {
  for (const client of [...clients]) removeClient(client);
}

function removeClient(client: Client): void {
  if (!clients.delete(client)) return;
  clearInterval(client.timer);
  try {
    client.controller.close();
  } catch {
    // Already closed by the client.
  }
}
