package nexus.io.websocket.ify;

import static org.junit.Assert.assertEquals;
import org.junit.Test;
import nexus.io.websocket.ify.service.SSHService;
import nexus.io.websocket.ify.vo.SSHTarget;

public class SSHServiceTest {
  @Test
  public void decodesTarget() {
    String message = "eyJ1c2VybmFtZSI6InJvb3QiLCJwYXNzd29yZCI6IjIyIiwiaG9zdCI6IjEyNy4wLjAuMSIsInBvcnQiOjIyfQ==";
    SSHTarget target = new SSHService().decodeBase64(message);
    assertEquals("127.0.0.1", target.getHost());
    assertEquals(Integer.valueOf(22), target.getPort());
    assertEquals("root", target.getUsername());
    assertEquals("22", target.getPassword());
  }
}
