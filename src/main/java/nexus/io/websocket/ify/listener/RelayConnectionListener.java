package nexus.io.websocket.ify.listener;

import nexus.io.tio.core.ChannelContext;
import nexus.io.tio.core.DefaultAioListener;
import nexus.io.websocket.ify.model.RelaySession;

public class RelayConnectionListener extends DefaultAioListener {
  @Override
  public void onBeforeClose(ChannelContext context, Throwable error, String reason, boolean remove) {
    RelaySession session = (RelaySession) context.getAttribute(RelaySession.ATTRIBUTE);
    if (session != null) {
      session.close("Relay peer disconnected");
    }
  }
}
