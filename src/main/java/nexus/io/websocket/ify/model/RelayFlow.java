package nexus.io.websocket.ify.model;

import java.nio.channels.ReadPendingException;
import nexus.io.tio.core.ChannelContext;

/** One direction. Charge before send: Tio can complete writes inline. */
final class RelayFlow {
  private static final int HIGH = 512 * 1024;
  private static final int LOW = HIGH / 2;
  // Also bound the number of tiny packets and queue nodes.
  private static final int PACKET_COST = 256;
  private long pending;
  private boolean paused;
  private boolean closed;
  private Runnable nextRead;

  synchronized void submitted(ChannelContext source, int bytes) {
    pending += bytes + PACKET_COST;
    if (pending >= HIGH && !closed) {
      paused = true;
      // Both relay handlers run inline in decode. Tio submits its next read on
      // this same thread after the current batch; never replace the socket itself.
      if (!(source.asynchronousSocketChannel instanceof RelayReadChannel)) {
        source.asynchronousSocketChannel = new RelayReadChannel(source.asynchronousSocketChannel, this);
      }
    }
  }

  synchronized boolean defer(Runnable read) {
    if (!paused || closed) return false;
    if (nextRead != null) throw new ReadPendingException();
    nextRead = read;
    return true;
  }

  void sent(int bytes) {
    Runnable read;
    synchronized (this) {
      pending -= bytes + PACKET_COST;
      if (!paused || pending > LOW) return;
      read = resume();
    }
    if (read != null) read.run();
  }

  void closed() {
    Runnable read;
    synchronized (this) {
      closed = true;
      read = resume();
    }
    // Complete the held read against the closed socket: Tio's failed callback
    // owns the pooled buffer and must release it exactly once.
    if (read != null) read.run();
  }

  private Runnable resume() {
    paused = false;
    Runnable read = nextRead;
    nextRead = null;
    return read;
  }
}
