package nexus.io.websocket.ify.model;

import java.util.concurrent.atomic.AtomicBoolean;
import nexus.io.aio.BytePacket;
import nexus.io.aio.Packet;
import nexus.io.tio.client.ClientChannelContext;
import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.core.Tio;
import nexus.io.tio.websocket.common.Opcode;
import nexus.io.tio.websocket.common.WebSocketResponse;

public class RelaySession {
  public static final String ATTRIBUTE = RelaySession.class.getName();
  private final ChannelContext websocket;
  private final ClientChannelContext tcp;
  private final AtomicBoolean closed = new AtomicBoolean();
  private final RelayFlow toTcp = new RelayFlow();
  private final RelayFlow toWebsocket = new RelayFlow();

  public RelaySession(ChannelContext websocket, ClientChannelContext tcp) {
    this.websocket = websocket;
    this.tcp = tcp;
  }

  public boolean sendToTcp(byte[] data) {
    toTcp.submitted(websocket, data.length);
    return Tio.send(tcp, new BytePacket(data));
  }

  public boolean sendToWebsocket(byte[] data) {
    toWebsocket.submitted(tcp, data.length);
    return Tio.send(websocket, WebSocketResponse.fromBytes(data));
  }

  public void sent(ChannelContext destination, Packet packet) {
    if (destination == tcp && packet instanceof BytePacket) {
      toTcp.sent(((BytePacket) packet).getBytes().length);
    } else if (destination == websocket && packet instanceof WebSocketResponse) {
      WebSocketResponse response = (WebSocketResponse) packet;
      if (response.getWsOpcode() == Opcode.BINARY) toWebsocket.sent(response.getBody().length);
    }
  }

  public boolean isClosed() {
    return closed.get();
  }

  public void close(String reason) {
    if (closed.compareAndSet(false, true)) {
      Tio.remove(tcp, reason);
      Tio.remove(websocket, reason);
      toTcp.closed();
      toWebsocket.closed();
    }
  }
}
