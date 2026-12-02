package com.courseqa.documents.service;

import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.RegionRecognition;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

@Service
public class RegionRecognitionService {
    private final Semaphore slots = new Semaphore(2);

    public RegionRecognition read(MultipartFile image) {
        if (image.getSize() < 33 || image.getSize() > 4_000_000) throw invalid();
        Path file = null, output = null;
        Process child = null;
        if (!slots.tryAcquire()) throw new ServiceException("MODEL_UNAVAILABLE", 503, "文字识别正在使用，请稍后重试。", true);
        try {
            byte[] png = image.getBytes();
            var header = ByteBuffer.wrap(png);
            if (header.getLong() != 0x89504e470d0a1a0aL || header.getInt() != 13 || header.getInt() != 0x49484452) throw invalid();
            int width = header.getInt(), height = header.getInt();
            if (width < 1 || height < 1 || width > 2048 || height > 2048) throw invalid();
            file = Files.createTempFile("courseqa-region-", ".png");
            Files.write(file, png);
            output = Files.createTempFile("courseqa-ocr-", ".txt");
            ProcessBuilder runner;
            if (System.getProperty("os.name").toLowerCase(Locale.ROOT).startsWith("windows")) {
                String script = new ClassPathResource("ocr/windows.ps1").getContentAsString(StandardCharsets.UTF_8);
                String command = Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE));
                runner = new ProcessBuilder("powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", command);
                runner.environment().put("COURSEQA_OCR_IMAGE", file.toString());
            } else {
                String languages = System.getenv().getOrDefault("RAG_OCR_LANGUAGES", "eng");
                runner = new ProcessBuilder("tesseract", file.toString(), "stdout", "-l", languages, "--psm", "6");
            }
            child = runner.redirectOutput(output.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!child.waitFor(20, TimeUnit.SECONDS) || child.exitValue() != 0) return new RegionRecognition("", false);
            try (var stream = Files.newInputStream(output)) {
                return new RegionRecognition(new String(stream.readNBytes(16000), StandardCharsets.UTF_8).strip(), true);
            }
        } catch (IOException ex) {
            return new RegionRecognition("", false);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new RegionRecognition("", false);
        } finally {
            if (child != null && child.isAlive()) child.destroyForcibly();
            remove(file);
            remove(output);
            slots.release();
        }
    }
    private static void remove(Path item) {
        if (item != null) try { Files.deleteIfExists(item); } catch (IOException ex) { item.toFile().deleteOnExit(); }
    }
    private static ServiceException invalid() {
        return new ServiceException("INVALID_REQUEST", 422, "请提供不超过 2048 像素、4 MB 的 PNG 选区。", false);
    }
}
