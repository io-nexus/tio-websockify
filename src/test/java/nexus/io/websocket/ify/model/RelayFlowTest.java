package nexus.io.websocket.ify.model;

import static org.junit.Assert.*;
import java.nio.ByteBuffer;
import java.nio.channels.AsynchronousSocketChannel;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import nexus.io.aio.BytePacket;
import nexus.io.tio.client.ClientChannelContext;
import nexus.io.tio.client.ClientTioConfig;
import nexus.io.tio.core.DefaultAioListener;
import nexus.io.tio.core.pool.EncodedBuffer;
import nexus.io.websocket.ify.handler.TcpRelayClientHandler;

public class RelayFlowTest {
  private final TcpRelayClientHandler handler = new TcpRelayClientHandler();
  private final ClientTioConfig config = new ClientTioConfig(handler, new DefaultAioListener());

  @Test
  public void borrowsWebsocketBytesButDetachesTcpReadBuffer() {
    byte[] bytes = {1, 2, 3};
    try (EncodedBuffer encoded = handler.encodeBuffer(new BytePacket(bytes), config, null)) {
      assertSame(bytes, encoded.buffer().array());
      assertEquals(bytes.length, encoded.buffer().remaining());
    }
    BytePacket decoded = (BytePacket) handler.decode(ByteBuffer.wrap(bytes), 3, 0, 3, null);
    bytes[0] = 9;
    assertArrayEquals(new byte[] {1, 2, 3}, decoded.getBytes());
  }

  @Test
  public void resumesOnceWhetherCompletionOrReadArrivesFirst() throws Exception {
    ClientChannelContext source = new ClientChannelContext(config, null);
    try (AsynchronousSocketChannel socket = AsynchronousSocketChannel.open()) {
      source.asynchronousSocketChannel = socket;
      RelayFlow flow = new RelayFlow();
      AtomicInteger reads = new AtomicInteger();
      int block = 256 * 1024;
      flow.submitted(source, block);
      assertSame(socket, source.asynchronousSocketChannel);
      flow.submitted(source, block);
      assertTrue(flow.defer(reads::incrementAndGet));
      flow.sent(block);
      assertEquals(0, reads.get());
      flow.sent(block);
      assertEquals(1, reads.get());

      flow.submitted(source, 2 * block);
      flow.sent(2 * block);
      assertFalse(flow.defer(reads::incrementAndGet));
      flow.submitted(source, 2 * block);
      assertTrue(flow.defer(reads::incrementAndGet));
      flow.closed();
      flow.sent(2 * block);
      flow.closed();
      assertEquals(2, reads.get());
    }
  }
}
