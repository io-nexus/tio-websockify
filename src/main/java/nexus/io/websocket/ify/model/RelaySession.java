package nexus.io.websocket.ify.model;

import java.util.concurrent.atomic.AtomicBoolean;
import nexus.io.tio.client.ClientChannelContext;
import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.core.Tio;

public class RelaySession {
  public static final String ATTRIBUTE = RelaySession.class.getName();
  private final ChannelContext websocket;
  private final ClientChannelContext tcp;
  private final AtomicBoolean closed = new AtomicBoolean();

  public RelaySession(ChannelContext websocket, ClientChannelContext tcp) {
    this.websocket = websocket;
    this.tcp = tcp;
  }

  public ChannelContext getWebsocket() {
    return websocket;
  }

  public ClientChannelContext getTcp() {
    return tcp;
  }

  public boolean isClosed() {
    return closed.get();
  }

  public void close(String reason) {
    if (closed.compareAndSet(false, true)) {
      Tio.remove(tcp, reason);
      Tio.remove(websocket, reason);
    }
  }
}
