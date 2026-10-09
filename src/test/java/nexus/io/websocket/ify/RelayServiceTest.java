package nexus.io.websocket.ify;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;
import org.junit.Test;
import nexus.io.tio.core.Node;
import nexus.io.websocket.ify.service.RelayService;

public class RelayServiceTest {
  @Test
  public void parsesHostAndIpv6() {
    Node host = RelayService.parseTarget(" localhost:5901 ");
    assertEquals("localhost", host.getHost());
    assertEquals(5901, host.getPort());
    Node ipv6 = RelayService.parseTarget("[::1]:5902");
    assertEquals("::1", ipv6.getHost());
    assertEquals(5902, ipv6.getPort());
  }

  @Test
  public void rejectsInvalidTargets() {
    String[] invalid = {null, "", "localhost", ":5901", "localhost:0", "localhost:65536",
        "localhost:abc", "localhost:5901/path", "user@localhost:5901", "localhost:5901?x=1",
        "localhost:5901#fragment", "::1:5901"};
    for (String target : invalid) {
      try {
        RelayService.parseTarget(target);
        fail("Expected invalid target: " + target);
      } catch (IllegalArgumentException expected) {
        // Invalid destinations must be rejected before connecting.
      }
    }
  }
}
