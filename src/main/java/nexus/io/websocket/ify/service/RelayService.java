package nexus.io.websocket.ify.service;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import nexus.io.aio.BytePacket;
import nexus.io.tio.client.ClientChannelContext;
import nexus.io.tio.client.ClientTioConfig;
import nexus.io.tio.client.ConnectionCompletionHandler;
import nexus.io.tio.client.ConnectionCompletionVo;
import nexus.io.tio.client.TioClient;
import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.core.Node;
import nexus.io.tio.core.Tio;
import nexus.io.tio.utils.environment.EnvUtils;
import nexus.io.websocket.ify.handler.TcpRelayClientHandler;
import nexus.io.websocket.ify.listener.RelayConnectionListener;
import nexus.io.websocket.ify.model.RelaySession;

public class RelayService {
  private final ClientTioConfig config;
  private final TioClient client;

  public RelayService() {
    config = new ClientTioConfig(new TcpRelayClientHandler(), new RelayConnectionListener());
    config.setName("vnc-relay");
    config.setHeartbeatTimeout(0);
    config.setConnectionCompletionHandler(new ConnectionCompletionHandler() {
      @Override
      public void completed(Void result, ConnectionCompletionVo attachment) {
        RelaySession session = (RelaySession) attachment.getChannelContext().getAttribute(RelaySession.ATTRIBUTE);
        if (session.isClosed()) {
          closePending(attachment);
          return;
        }
        super.completed(result, attachment);
        if (session.isClosed()) {
          closePending(attachment);
          Tio.remove(attachment.getChannelContext(), "Relay already closed");
        }
      }

      @Override
      public void failed(Throwable error, ConnectionCompletionVo attachment) {
        closePending(attachment);
        super.failed(error, attachment);
      }
    });
    try {
      client = new TioClient(config);
    } catch (IOException error) {
      throw new UncheckedIOException("Unable to initialize the VNC relay client", error);
    }
  }

  private void closePending(ConnectionCompletionVo attachment) {
    try {
      attachment.getAsynchronousSocketChannel().close();
    } catch (IOException ignored) {
      // The failed socket may already be closed.
    } finally {
      if (attachment.getCountDownLatch() != null) {
        attachment.getCountDownLatch().countDown();
      }
    }
  }

  public static Node parseTarget(String value) {
    if (value == null || value.trim().isEmpty()) {
      throw new IllegalArgumentException("vnc-server must be host:port or [IPv6]:port");
    }
    URI target = URI.create("tcp://" + value.trim());
    if (target.getHost() == null || target.getPort() < 1 || target.getPort() > 65535
        || target.getUserInfo() != null || target.getQuery() != null || target.getFragment() != null
        || !target.getPath().isEmpty()) {
      throw new IllegalArgumentException("vnc-server must be host:port or [IPv6]:port");
    }
    String host = target.getHost();
    if (host.startsWith("[")) {
      host = host.substring(1, host.length() - 1);
    }
    return new Node(host, target.getPort());
  }

  public void connect(ChannelContext websocket) throws Exception {
    Node target = parseTarget(EnvUtils.getStr("vnc-server"));
    ClientChannelContext tcp = new ClientChannelContext(config, null);
    RelaySession session = new RelaySession(websocket, tcp);
    tcp.setAttribute(RelaySession.ATTRIBUTE, session);
    websocket.setAttribute(RelaySession.ATTRIBUTE, session);
    if (websocket.isClosed || websocket.isRemoved || websocket.isWaitingClose) {
      session.close("WebSocket already closed");
      return;
    }
    try {
      client.connect(target, null, 0, tcp, 5);
      if (tcp.isClosed || tcp.isRemoved || tcp.asynchronousSocketChannel == null) {
        session.close("VNC connection failed");
      }
    } catch (Exception error) {
      session.close("VNC connection failed");
      throw error;
    }
  }

  public void forward(ChannelContext websocket, byte[] data) {
    RelaySession session = (RelaySession) websocket.getAttribute(RelaySession.ATTRIBUTE);
    if (session == null || session.isClosed() || !Tio.send(session.getTcp(), new BytePacket(data))) {
      close(websocket, "VNC connection unavailable");
    }
  }

  public void close(ChannelContext websocket, String reason) {
    RelaySession session = (RelaySession) websocket.getAttribute(RelaySession.ATTRIBUTE);
    if (session != null) {
      session.close(reason);
    } else {
      Tio.remove(websocket, reason);
    }
  }
}
