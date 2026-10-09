package nexus.io.websocket.ify.handler;

import lombok.extern.slf4j.Slf4j;
import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.http.common.HttpRequest;
import nexus.io.tio.http.common.HttpResponse;
import nexus.io.tio.websocket.common.WebSocketRequest;
import nexus.io.tio.websocket.server.handler.IWebSocketHandler;
import nexus.io.websocket.ify.service.RelayService;

@Slf4j
public class WebsockifyHandler implements IWebSocketHandler {
  private final RelayService service = new RelayService();

  @Override
  public void onAfterHandshaked(HttpRequest request, HttpResponse response, ChannelContext context) {
    try {
      service.connect(context);
    } catch (Exception error) {
      log.warn("Unable to connect VNC relay", error);
      service.close(context, "VNC connection failed");
    }
  }

  @Override
  public Object onBytes(WebSocketRequest request, byte[] data, ChannelContext context) {
    service.forward(context, data);
    return null;
  }

  @Override
  public Object onClose(WebSocketRequest request, byte[] data, ChannelContext context) {
    service.close(context, "WebSocket closed");
    return null;
  }

  @Override
  public HttpResponse handshake(HttpRequest request, HttpResponse response, ChannelContext context) {
    return response;
  }

  @Override
  public Object onText(WebSocketRequest request, String text, ChannelContext context) {
    service.close(context, "Only binary VNC frames are supported");
    return null;
  }
}
