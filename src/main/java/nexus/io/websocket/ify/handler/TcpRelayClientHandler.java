package nexus.io.websocket.ify.handler;

import java.nio.ByteBuffer;

import nexus.io.aio.BytePacket;
import nexus.io.aio.Packet;
import nexus.io.tio.client.intf.ClientAioHandler;
import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.core.Tio;
import nexus.io.tio.core.TioConfig;
import nexus.io.tio.core.pool.EncodedBuffer;
import nexus.io.websocket.ify.model.RelaySession;

public class TcpRelayClientHandler implements ClientAioHandler {

  @Override
  public Packet decode(ByteBuffer buffer, int limit, int position, int readableLength, ChannelContext ctx) {
    // The read buffer is reused before the asynchronous WebSocket write finishes.
    byte[] bs = new byte[readableLength];
    buffer.get(bs);
    return new BytePacket(bs);
  }

  @Override
  public ByteBuffer encode(Packet packet, TioConfig tioConfig, ChannelContext ctx) {
    // WebSocket decoding already produced an independent, unmasked array.
    return ByteBuffer.wrap(((BytePacket) packet).getBytes()).order(tioConfig.getByteOrder());
  }

  @Override
  public EncodedBuffer encodeBuffer(Packet packet, TioConfig tioConfig, ChannelContext ctx) {
    // This is packet storage, not a pool allocation for Tio's cleaner queue.
    return EncodedBuffer.borrowed(encode(packet, tioConfig, ctx));
  }

  @Override
  public void handler(Packet packet, ChannelContext tcpCtx) throws Exception {
    RelaySession session = (RelaySession) tcpCtx.getAttribute(RelaySession.ATTRIBUTE);
    if (session == null || session.isClosed()) {
      Tio.remove(tcpCtx, "WebSocket unavailable");
      return;
    }
    byte[] bs = ((BytePacket) packet).getBytes();
    if (!session.sendToWebsocket(bs)) {
      session.close("WebSocket send failed");
    }
  }

  @Override
  public Packet heartbeatPacket(ChannelContext channelContext) {
    return null;
  }
}
