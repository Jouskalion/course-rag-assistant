// 负责人 B。
package com.courseqa.documents.service;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.internal.ParsedPage;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.text.PDFTextStripper;
@Service
public class PdfPageExtractor {
    private static final int MAX_PAGES = 200;
    private static final int LOW_TEXT_CODE_POINTS = 20;
    public List<ParsedPage> extract(UUID documentId, Path file) {
        if (!Files.isRegularFile(file)) throw parseFailed("原文件不存在");
        try (PDDocument pdf = Loader.loadPDF(file.toFile())) {
            if (pdf.isEncrypted()) throw pdfError("PDF_ENCRYPTED", "PDF 已加密或禁止提取文字");
            int pageCount = pdf.getNumberOfPages();
            if (pageCount > MAX_PAGES) throw pdfError("PDF_TOO_MANY_PAGES", "PDF 超过 200 页上限");
            PDFTextStripper stripper = new PDFTextStripper();
            // 默认 pageEnd 是平台换行符，会让无字形页也带一个换行；置空后空白页才是真正空文本。
            stripper.setPageStart("");
            stripper.setPageEnd("");
            List<ParsedPage> pages = new ArrayList<>(pageCount);
            for (int pageNo = 1; pageNo <= pageCount; pageNo++) {
                stripper.setStartPage(pageNo);
                stripper.setEndPage(pageNo);
                String text = normalize(stripper.getText(pdf));
                int meaningful = meaningfulCodePoints(text);
                String status = meaningful == 0 ? "empty"
                        : (meaningful < LOW_TEXT_CODE_POINTS ? "low_text" : "text");
                pages.add(new ParsedPage(documentId, pageNo, text, status));
            }
            if (pages.stream().noneMatch(page -> "text".equals(page.extractionStatus())
                    || "low_text".equals(page.extractionStatus()))) {
                throw pdfError("PDF_NO_TEXT", "PDF 没有可用文字");
            }
            return List.copyOf(pages);
        } catch (InvalidPasswordException exception) {
            // 需要密码的 PDF 在 loadPDF 阶段就抛异常，先于 isEncrypted 分支。
            throw pdfError("PDF_ENCRYPTED", "PDF 已加密或禁止提取文字");
        } catch (IOException exception) {
            throw parseFailed("PDF 解析失败");
        }
    }
    // PDFTextStripper 用平台换行，统一成 LF 再定位码点。
    private String normalize(String text) {
        return text.replace("\r\n", "\n").replace('\r', '\n');
    }
    // 只有非空白码点算有效文字，避免纯空白页被判成 low_text。
    private int meaningfulCodePoints(String text) {
        int count = 0;
        for (int offset = 0; offset < text.length();) {
            int codePoint = text.codePointAt(offset);
            offset += Character.charCount(codePoint);
            if (!isPageWhitespace(codePoint)) count++;
        }
        return count;
    }
    static boolean isPageWhitespace(int codePoint) {
        // PDF layout can include non-breaking spaces, which Java excludes from isWhitespace.
        return Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint);
    }
    private ServiceException pdfError(String code, String message) {
        return new ServiceException(code, 415, message, false);
    }
    private ServiceException parseFailed(String message) {
        return new ServiceException("PDF_PARSE_FAILED", 415, message, false);
    }
}
