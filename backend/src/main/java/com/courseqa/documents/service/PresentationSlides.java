package com.courseqa.documents.service;

import com.courseqa.common.ServiceException;
import com.courseqa.contracts.internal.ParsedPage;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.apache.poi.sl.usermodel.*;

final class PresentationSlides {
    private PresentationSlides() {}

    static List<ParsedPage> extract(UUID id, Path file) {
        try (SlideShow<?, ?> deck = SlideShowFactory.create(file.toFile(), null, true)) {
            var slides = deck.getSlides();
            if (slides.size() > 200) throw new ServiceException("PRESENTATION_TOO_MANY_SLIDES", 415, "每份课件最多支持 200 张幻灯片", false);
            List<ParsedPage> pages = new ArrayList<>(slides.size());
            for (var slide : slides) {
                var lines = new ArrayList<String>();
                String title = slide.getTitle();
                if (title != null && !title.isBlank()) lines.add(title.strip().replaceAll("\\s+", " "));
                for (var shape : slide.getShapes()) collect(shape, lines, title);
                String text = String.join("\n", lines);
                long length = text.codePoints().filter(c -> !PdfPageExtractor.isPageWhitespace(c)).count();
                pages.add(new ParsedPage(id, pages.size() + 1, text, length == 0 ? "empty" : length < 20 ? "low_text" : "text"));
            }
            if (pages.stream().noneMatch(p -> !p.text().isBlank())) {
                throw new ServiceException("PRESENTATION_NO_TEXT", 415, "课件中没有可提取的文字。仅含图片的幻灯片不能用于文字问答。", false);
            }
            return pages;
        } catch (ServiceException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            throw unreadable();
        }
    }

    private static void collect(Shape<?, ?> shape, List<String> lines, String title) {
        if (shape instanceof TableShape<?, ?> table) {
            for (int row = 0; row < table.getNumberOfRows(); row++) {
                var cells = new ArrayList<String>();
                for (int col = 0; col < table.getNumberOfColumns(); col++) {
                    var cell = table.getCell(row, col);
                    if (cell != null && !cell.getText().isBlank()) cells.add(cell.getText().strip());
                }
                if (!cells.isEmpty()) lines.add(String.join(" · ", cells));
            }
        } else if (shape instanceof GroupShape<?, ?> group) {
            for (var child : group.getShapes()) collect(child, lines, title);
        } else if (shape instanceof TextShape<?, ?> box) {
            var placeholder = box.getPlaceholder();
            if (placeholder == Placeholder.SLIDE_NUMBER || placeholder == Placeholder.FOOTER
                    || placeholder == Placeholder.HEADER || placeholder == Placeholder.DATETIME) return;
            if (title != null && box.getText().strip().equals(title.strip())) return;
            for (var paragraph : box.getTextParagraphs()) {
                StringBuilder value = new StringBuilder();
                for (var run : paragraph.getTextRuns()) value.append(run.getRawText());
                String indent = "  ".repeat(Math.clamp(paragraph.getIndentLevel(), 0, 8));
                for (String line : value.toString().split("\\R")) {
                    if (!line.isBlank()) lines.add(indent + line.strip());
                }
            }
        }
    }

    static byte[] image(Path file, int pageNo) {
        try (SlideShow<?, ?> deck = SlideShowFactory.create(file.toFile(), null, true)) {
            if (pageNo < 1 || pageNo > deck.getSlides().size() || pageNo > 200) {
                throw new ServiceException("NOT_FOUND", 404, "这张幻灯片不存在", false);
            }
            Dimension size = deck.getPageSize();
            if (size.width < 1 || size.height < 1) throw unreadable();
            double scale = Math.min(1440d / size.width, 1080d / size.height);
            BufferedImage image = new BufferedImage(Math.max(1, (int) Math.ceil(size.width * scale)),
                    Math.max(1, (int) Math.ceil(size.height * scale)), BufferedImage.TYPE_INT_RGB);
            var graphics = image.createGraphics();
            try {
                graphics.setColor(Color.WHITE);
                graphics.fillRect(0, 0, image.getWidth(), image.getHeight());
                graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                graphics.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
                graphics.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
                graphics.scale(scale, scale);
                deck.getSlides().get(pageNo - 1).draw(graphics);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                ImageIO.write(image, "png", out);
                return out.toByteArray();
            } finally {
                graphics.dispose();
                image.flush();
            }
        } catch (ServiceException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            throw new ServiceException("INVALID_PRESENTATION", 422, "无法渲染这张幻灯片，可查看文字或下载原课件。", false);
        }
    }

    private static ServiceException unreadable() {
        return new ServiceException("INVALID_PRESENTATION", 415, "无法读取 PowerPoint 课件，请检查文件是否损坏或加密。", false);
    }
}
