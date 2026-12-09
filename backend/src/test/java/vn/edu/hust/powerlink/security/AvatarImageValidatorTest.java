package vn.edu.hust.powerlink.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.PayloadTooLargeException;

class AvatarImageValidatorTest {

    @Test
    void acceptsValidPngJpegAndStaticWebp() throws IOException {
        byte[] png = encodeImage("png", 64, 64);
        AvatarImageValidator.ValidatedAvatar pngRes = AvatarImageValidator.validate(
                new MockMultipartFile("file", "avatar.bin", "application/octet-stream", png));
        assertThat(pngRes.extension()).isEqualTo("png");
        assertThat(pngRes.width()).isEqualTo(64);
        assertThat(pngRes.height()).isEqualTo(64);

        byte[] jpg = encodeImage("jpg", 80, 80);
        AvatarImageValidator.ValidatedAvatar jpgRes = AvatarImageValidator.validate(
                new MockMultipartFile("file", "avatar.jpg", "image/jpeg", jpg));
        assertThat(jpgRes.extension()).isEqualTo("jpg");
        assertThat(jpgRes.width()).isEqualTo(80);

        byte[] staticWebp = minimalStaticVp8lWebp(32, 32);
        AvatarImageValidator.ValidatedAvatar webpRes = AvatarImageValidator.validate(
                new MockMultipartFile("file", "avatar.webp", "image/webp", staticWebp));
        assertThat(webpRes.extension()).isEqualTo("webp");
        assertThat(webpRes.width()).isEqualTo(32);
        assertThat(webpRes.height()).isEqualTo(32);
    }

    @Test
    void rejectsSvgGifAnimatedWebpOversizedAndEmptyPayloads() {
        MockMultipartFile svg = new MockMultipartFile(
                "file", "bad.png", "image/png",
                "<svg xmlns=\"http://www.w3.org/2000/svg\"/>".getBytes(StandardCharsets.UTF_8)
        );
        assertThatThrownBy(() -> AvatarImageValidator.validate(svg))
                .isInstanceOf(BadRequestException.class)
                .hasFieldOrPropertyWithValue("code", "VALIDATION_ERROR");

        MockMultipartFile gif = new MockMultipartFile(
                "file", "bad.gif", "image/gif",
                "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;".getBytes(StandardCharsets.ISO_8859_1)
        );
        assertThatThrownBy(() -> AvatarImageValidator.validate(gif))
                .isInstanceOf(BadRequestException.class);

        byte[] animatedWebp = animatedVp8xWebp();
        assertThatThrownBy(() -> AvatarImageValidator.validate(
                new MockMultipartFile("file", "anim.webp", "image/webp", animatedWebp)))
                .isInstanceOf(BadRequestException.class);

        byte[] tooLarge = new byte[(int) AvatarImageValidator.MAX_AVATAR_BYTES + 1];
        assertThatThrownBy(() -> AvatarImageValidator.validate(
                new MockMultipartFile("file", "big.png", "image/png", tooLarge)))
                .isInstanceOf(PayloadTooLargeException.class)
                .hasFieldOrPropertyWithValue("code", "PAYLOAD_TOO_LARGE");

        assertThatThrownBy(() -> AvatarImageValidator.validate(
                new MockMultipartFile("file", "empty.png", "image/png", new byte[0])))
                .isInstanceOf(BadRequestException.class);
    }

    private static byte[] encodeImage(String format, int w, int h) throws IOException {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    private static byte[] minimalStaticVp8lWebp(int width, int height) {
        long packed = ((long) (width - 1) & 0x3FFFL) | (((long) (height - 1) & 0x3FFFL) << 14);
        byte[] chunk = new byte[]{
                'V', 'P', '8', 'L',
                6, 0, 0, 0,
                0x2F,
                (byte) (packed & 0xFF),
                (byte) ((packed >> 8) & 0xFF),
                (byte) ((packed >> 16) & 0xFF),
                (byte) ((packed >> 24) & 0xFF),
                0x00
        };
        int riffSize = 4 + chunk.length;
        byte[] out = new byte[12 + chunk.length];
        out[0] = 'R';
        out[1] = 'I';
        out[2] = 'F';
        out[3] = 'F';
        out[4] = (byte) (riffSize & 0xFF);
        out[5] = (byte) ((riffSize >> 8) & 0xFF);
        out[6] = (byte) ((riffSize >> 16) & 0xFF);
        out[7] = (byte) ((riffSize >> 24) & 0xFF);
        out[8] = 'W';
        out[9] = 'E';
        out[10] = 'B';
        out[11] = 'P';
        System.arraycopy(chunk, 0, out, 12, chunk.length);
        return out;
    }

    private static byte[] animatedVp8xWebp() {
        byte[] vp8x = new byte[]{
                'V', 'P', '8', 'X',
                10, 0, 0, 0,
                0x02, 0, 0, 0,
                31, 0, 0,
                31, 0, 0
        };
        int riffSize = 4 + vp8x.length;
        byte[] out = new byte[12 + vp8x.length];
        out[0] = 'R';
        out[1] = 'I';
        out[2] = 'F';
        out[3] = 'F';
        out[4] = (byte) (riffSize & 0xFF);
        out[8] = 'W';
        out[9] = 'E';
        out[10] = 'B';
        out[11] = 'P';
        System.arraycopy(vp8x, 0, out, 12, vp8x.length);
        return out;
    }
}
