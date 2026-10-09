package nexus.io.websocket.ify;

import nexus.io.tio.boot.TioApplication;
import nexus.io.tio.boot.server.TioBootServer;
import nexus.io.websocket.ify.config.WebHelloConfig;
import nexus.io.websocket.ify.listener.RelayConnectionListener;

public class WebsocketIfyApp {
  public static void main(String[] args) {
    long start = System.currentTimeMillis();
    TioBootServer.me().setServerAioListener(new RelayConnectionListener());
    TioApplication.run(WebsocketIfyApp.class, new WebHelloConfig(), args);
    long end = System.currentTimeMillis();
    System.out.println((end - start) + "ms");
  }
}
