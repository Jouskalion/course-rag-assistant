// 负责人 B。
package com.courseqa.documents.service;
import com.courseqa.contracts.internal.ChunkDraft;
import com.courseqa.contracts.internal.ParsedPage;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
@Service
public class PageChunker {
    private static final int TARGET = 700;
    private static final int MAX = 1000;
    private static final int OVERLAP = 100;
    public List<ChunkDraft> split(UUID documentId, List<ParsedPage> pages) {
        List<ChunkDraft> chunks = new ArrayList<>();
        int ordinal = 0;
        for (ParsedPage page : pages) {
            String text = page.text();
            int length = text.codePointCount(0, text.length());
            if (length == 0) continue;
            int start = 0;
            while (start < length) {
                int end = Math.min(start + TARGET, length);
                if (end - start > MAX) end = start + MAX;
                String slice = slice(text, start, end);
                String search = searchText(slice);
                if (!search.isEmpty()) {
                    chunks.add(new ChunkDraft(
                            UUID.randomUUID(),
                            documentId, ordinal++, page.pageNo(), start, end,
                            slice, search));
                }
                // 跳过纯空白切片时也必须推进 start，否则会原地死循环占住课程锁。
                if (end >= length) break;
                start = Math.max(start + 1, end - OVERLAP);
            }
        }
        return List.copyOf(chunks);
    }
    // 用码点偏移切片，位置与页文本严格对应。
    private String slice(String text, int startCodePoint, int endCodePoint) {
        int from = text.offsetByCodePoints(0, startCodePoint);
        int to = text.offsetByCodePoints(from, endCodePoint - startCodePoint);
        return text.substring(from, to);
    }
    // 检索文本把空白折叠为单空格；C 侧按同一规则再提取技术词。
    private String searchText(String text) {
        StringBuilder normalized = new StringBuilder(text.length());
        boolean pendingSpace = false;
        for (int offset = 0; offset < text.length();) {
            int codePoint = text.codePointAt(offset);
            offset += Character.charCount(codePoint);
            if (PdfPageExtractor.isPageWhitespace(codePoint)) {
                pendingSpace = normalized.length() > 0;
            } else {
                if (pendingSpace) normalized.append(' ');
                normalized.appendCodePoint(codePoint);
                pendingSpace = false;
            }
        }
        return normalized.toString();
    }
}
