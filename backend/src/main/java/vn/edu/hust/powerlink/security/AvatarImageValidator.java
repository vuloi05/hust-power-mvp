package vn.edu.hust.powerlink.security;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.springframework.web.multipart.MultipartFile;
import vn.edu.hust.powerlink.common.exception.BadRequestException;
import vn.edu.hust.powerlink.common.exception.FieldViolation;
import vn.edu.hust.powerlink.common.exception.PayloadTooLargeException;

public final class AvatarImageValidator {

    public static final long MAX_AVATAR_BYTES = 2_097_152L;
    public static final int MIN_DIMENSION_PX = 1;
    public static final int MAX_DIMENSION_PX = 4096;

    private static final String FIELD_FILE = "file";
    private static final String MSG_INVALID_FORMAT = "must be a static JPEG, PNG, or WebP image";
    private static final int BYTE_MASK = 0xFF;
    private static final int RIFF_HEADER_BYTES = 12;
    private static final int CHUNK_HEADER_BYTES = 8;
    private static final int VP8X_ANIMATION_FLAG = 0x02;

    private AvatarImageValidator() {
    }

    public static ValidatedAvatar validate(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw invalidFile("avatar file is required");
        }
        if (file.getSize() > MAX_AVATAR_BYTES) {
            throw new PayloadTooLargeException(
                    "Avatar file exceeds 2 MB limit.",
                    List.of(new FieldViolation(FIELD_FILE, "must not exceed 2 MB"))
            );
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw invalidFile("unable to read uploaded file", ex);
        }
        if (bytes.length == 0) {
            throw invalidFile("avatar file is empty");
        }
        if (bytes.length > MAX_AVATAR_BYTES) {
            throw new PayloadTooLargeException(
                    "Avatar file exceeds 2 MB limit.",
                    List.of(new FieldViolation(FIELD_FILE, "must not exceed 2 MB"))
            );
        }

        if (isJpeg(bytes)) {
            Dimensions dims = readImageIoDimensions(bytes, "jpeg");
            return new ValidatedAvatar(bytes, "jpg", dims.width(), dims.height());
        }
        if (isPng(bytes)) {
            Dimensions dims = readImageIoDimensions(bytes, "png");
            return new ValidatedAvatar(bytes, "png", dims.width(), dims.height());
        }
        if (isWebpHeader(bytes)) {
            Dimensions dims = validateStaticWebpAndReadDimensions(bytes);
            return new ValidatedAvatar(bytes, "webp", dims.width(), dims.height());
        }
        throw invalidFile(MSG_INVALID_FORMAT);
    }

    private static boolean isJpeg(byte[] bytes) {
        return bytes.length >= 3
                && (bytes[0] & BYTE_MASK) == 0xFF
                && (bytes[1] & BYTE_MASK) == 0xD8
                && (bytes[2] & BYTE_MASK) == 0xFF;
    }

    private static boolean isPng(byte[] bytes) {
        return bytes.length >= 8
                && (bytes[0] & BYTE_MASK) == 0x89
                && bytes[1] == 0x50
                && bytes[2] == 0x4E
                && bytes[3] == 0x47
                && bytes[4] == 0x0D
                && bytes[5] == 0x0A
                && bytes[6] == 0x1A
                && bytes[7] == 0x0A;
    }

    private static boolean isWebpHeader(byte[] bytes) {
        return bytes.length >= RIFF_HEADER_BYTES
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P';
    }

    private static Dimensions readImageIoDimensions(byte[] bytes, String formatName) {
        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (iis == null) {
                throw invalidFile(MSG_INVALID_FORMAT);
            }
            Iterator<ImageReader> readers = ImageIO.getImageReadersByFormatName(formatName);
            if (!readers.hasNext()) {
                throw invalidFile(MSG_INVALID_FORMAT);
            }
            ImageReader reader = readers.next();
            try {
                // Read header metadata only to prevent full-image decompression bombs.
                reader.setInput(iis, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                validateBounds(width, height);
                return new Dimensions(width, height);
            } finally {
                reader.dispose();
            }
        } catch (BadRequestException ex) {
            throw ex;
        } catch (IOException | RuntimeException ex) {
            throw invalidFile(MSG_INVALID_FORMAT, ex);
        }
    }

    private static Dimensions validateStaticWebpAndReadDimensions(byte[] bytes) {
        int offset = RIFF_HEADER_BYTES;
        Dimensions resolved = null;
        while (offset + CHUNK_HEADER_BYTES <= bytes.length) {
            String chunkId = new String(bytes, offset, 4, StandardCharsets.US_ASCII);
            long chunkSize = readUint32Le(bytes, offset + 4);
            int dataStart = offset + CHUNK_HEADER_BYTES;
            if (chunkSize > bytes.length - dataStart) {
                throw invalidFile("corrupt WebP container");
            }
            int sizeInt = (int) chunkSize;
            if ("ANIM".equals(chunkId) || "ANMF".equals(chunkId)) {
                throw invalidFile("animated WebP images are not supported");
            }
            if ("VP8X".equals(chunkId)) {
                if (sizeInt < 10) {
                    throw invalidFile("corrupt WebP VP8X chunk");
                }
                if ((bytes[dataStart] & VP8X_ANIMATION_FLAG) != 0) {
                    throw invalidFile("animated WebP images are not supported");
                }
                if (resolved == null) {
                    int width = readUint24Le(bytes, dataStart + 4) + 1;
                    int height = readUint24Le(bytes, dataStart + 7) + 1;
                    resolved = new Dimensions(width, height);
                }
            } else if ("VP8 ".equals(chunkId) && resolved == null) {
                if (sizeInt < 10
                        || (bytes[dataStart + 3] & BYTE_MASK) != 0x9D
                        || (bytes[dataStart + 4] & BYTE_MASK) != 0x01
                        || (bytes[dataStart + 5] & BYTE_MASK) != 0x2A) {
                    throw invalidFile("invalid WebP VP8 bitstream");
                }
                int width = readUint16Le(bytes, dataStart + 6) & 0x3FFF;
                int height = readUint16Le(bytes, dataStart + 8) & 0x3FFF;
                resolved = new Dimensions(width, height);
            } else if ("VP8L".equals(chunkId) && resolved == null) {
                if (sizeInt < 5 || (bytes[dataStart] & BYTE_MASK) != 0x2F) {
                    throw invalidFile("invalid WebP VP8L bitstream");
                }
                long bits = readUint32Le(bytes, dataStart + 1);
                int width = (int) (bits & 0x3FFF) + 1;
                int height = (int) ((bits >> 14) & 0x3FFF) + 1;
                resolved = new Dimensions(width, height);
            }
            long paddedSize = chunkSize + (chunkSize & 1L);
            if (paddedSize > bytes.length - dataStart) {
                break;
            }
            offset = dataStart + (int) paddedSize;
        }
        if (resolved == null) {
            throw invalidFile(MSG_INVALID_FORMAT);
        }
        validateBounds(resolved.width(), resolved.height());
        return resolved;
    }

    private static void validateBounds(int width, int height) {
        if (width < MIN_DIMENSION_PX || width > MAX_DIMENSION_PX
                || height < MIN_DIMENSION_PX || height > MAX_DIMENSION_PX) {
            throw invalidFile("image dimensions must be between 1 and 4096 pixels");
        }
    }

    private static long readUint32Le(byte[] bytes, int offset) {
        return (bytes[offset] & 0xFFL)
                | ((bytes[offset + 1] & 0xFFL) << 8)
                | ((bytes[offset + 2] & 0xFFL) << 16)
                | ((bytes[offset + 3] & 0xFFL) << 24);
    }

    private static int readUint24Le(byte[] bytes, int offset) {
        return (bytes[offset] & BYTE_MASK)
                | ((bytes[offset + 1] & BYTE_MASK) << 8)
                | ((bytes[offset + 2] & BYTE_MASK) << 16);
    }

    private static int readUint16Le(byte[] bytes, int offset) {
        return (bytes[offset] & BYTE_MASK) | ((bytes[offset + 1] & BYTE_MASK) << 8);
    }

    private static BadRequestException invalidFile(String detail) {
        return invalidFile(detail, null);
    }

    private static BadRequestException invalidFile(String detail, Throwable cause) {
        return new BadRequestException(
                "Invalid avatar image.",
                List.of(new FieldViolation(FIELD_FILE, detail)),
                cause
        );
    }

    private record Dimensions(int width, int height) {
    }

    public record ValidatedAvatar(byte[] bytes, String extension, int width, int height) {
        public ValidatedAvatar {
            bytes = bytes.clone();
        }

        @Override
        public byte[] bytes() {
            return bytes.clone();
        }
    }
}
