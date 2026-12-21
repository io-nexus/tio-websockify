package nexus.io.websocket.ify.model;

import java.io.IOException;
import java.net.SocketAddress;
import java.net.SocketOption;
import java.nio.ByteBuffer;
import java.nio.channels.AsynchronousSocketChannel;
import java.nio.channels.CompletionHandler;
import java.util.Set;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/** Tio 2.1.9 has no read suspension hook. Only defer its single-buffer asynchronous read. */
final class RelayReadChannel extends AsynchronousSocketChannel {
  private final AsynchronousSocketChannel socket;
  private final RelayFlow flow;

  RelayReadChannel(AsynchronousSocketChannel socket, RelayFlow flow) {
    super(socket.provider());
    this.socket = socket;
    this.flow = flow;
  }

  @Override
  public <A> void read(ByteBuffer dst, long timeout, TimeUnit unit, A attachment, CompletionHandler<Integer, ? super A> handler) {
    if (timeout == 0 && flow.defer(() -> {
      try {
        socket.read(dst, attachment, handler);
      } catch (RuntimeException error) {
        handler.failed(error, attachment);
      }
    })) return;
    socket.read(dst, timeout, unit, attachment, handler);
  }

  @Override public void close() throws IOException { socket.close(); }
  @Override public boolean isOpen() { return socket.isOpen(); }
  @Override public SocketAddress getLocalAddress() throws IOException { return socket.getLocalAddress(); }
  @Override public SocketAddress getRemoteAddress() throws IOException { return socket.getRemoteAddress(); }
  @Override public Set<SocketOption<?>> supportedOptions() { return socket.supportedOptions(); }
  @Override public <T> T getOption(SocketOption<T> option) throws IOException { return socket.getOption(option); }
  @Override public <T> AsynchronousSocketChannel setOption(SocketOption<T> option, T value) throws IOException {
    socket.setOption(option, value);
    return this;
  }
  @Override public AsynchronousSocketChannel bind(SocketAddress local) throws IOException { socket.bind(local); return this; }
  @Override public AsynchronousSocketChannel shutdownInput() throws IOException { socket.shutdownInput(); return this; }
  @Override public AsynchronousSocketChannel shutdownOutput() throws IOException { socket.shutdownOutput(); return this; }
  @Override public Future<Void> connect(SocketAddress remote) { return socket.connect(remote); }
  @Override public <A> void connect(SocketAddress remote, A a, CompletionHandler<Void, ? super A> h) { socket.connect(remote, a, h); }
  @Override public Future<Integer> read(ByteBuffer dst) { return socket.read(dst); }
  @Override public Future<Integer> write(ByteBuffer src) { return socket.write(src); }
  @Override public <A> void write(ByteBuffer src, long timeout, TimeUnit unit, A a, CompletionHandler<Integer, ? super A> h) {
    socket.write(src, timeout, unit, a, h);
  }
  @Override public <A> void read(ByteBuffer[] dst, int off, int len, long timeout, TimeUnit unit, A a, CompletionHandler<Long, ? super A> h) {
    socket.read(dst, off, len, timeout, unit, a, h);
  }
  @Override public <A> void write(ByteBuffer[] src, int off, int len, long timeout, TimeUnit unit, A a, CompletionHandler<Long, ? super A> h) {
    socket.write(src, off, len, timeout, unit, a, h);
  }
}
