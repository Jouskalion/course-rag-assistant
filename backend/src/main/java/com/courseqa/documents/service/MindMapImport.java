package com.courseqa.documents.service;

import com.courseqa.common.ModelJson;
import com.courseqa.common.ServiceException;
import com.courseqa.contracts.dto.MapTopic;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.zip.ZipFile;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.springframework.web.multipart.MultipartFile;
import org.w3c.dom.Element;
import tools.jackson.databind.JsonNode;

public final class MindMapImport {
    private static final int LIMIT = 8 * 1024 * 1024;
    private static final Pattern HEADING = Pattern.compile("^(#{1,6})\\s+(.+)$");
    private static final Pattern BULLET = Pattern.compile("^(\\s*)(?:[-*+]|\\d+[.)])\\s+(.+)$");
    private MindMapImport() {}

    public static MapTopic read(MultipartFile file) {
        if (file.isEmpty() || file.getSize() > LIMIT) throw invalid("底稿须为 1 字节至 8 MiB");
        String name = String.valueOf(file.getOriginalFilename());
        String lower = name.toLowerCase(Locale.ROOT);
        try {
            MapTopic result;
            if (lower.endsWith(".xmind")) result = readXmind(file, basename(name));
            else if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
                result = markdown(StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(file.getBytes())).toString(), basename(name));
            } else throw invalid("请选择 XMind 或 UTF-8 Markdown 大纲");
            MindMapService.validate(result, 0, new int[]{2500, 12000});
            return result;
        } catch (ServiceException e) { throw e; }
        catch (Exception e) { throw invalid("无法读取底稿，请检查文件格式、编码或加密设置"); }
    }

    private static String basename(String name) {
        return name.replace('\\','/').replaceFirst("^.*/", "").replaceFirst("\\.[^.]+$", "");
    }

    private static MapTopic readXmind(MultipartFile upload, String title) throws Exception {
        var temp = Files.createTempFile("course-outline-", ".xmind");
        try {
            upload.transferTo(temp);
            try (ZipFile zip = new ZipFile(temp.toFile())) {
                var entry = zip.getEntry("content.json");
                boolean modern = entry != null;
                if (!modern) entry = zip.getEntry("content.xml");
                if (entry == null) throw invalid("XMind 文件缺少主题内容");
                if (entry.getSize() > LIMIT) throw MindMapService.limit();
                byte[] bytes;
                try (var in = zip.getInputStream(entry)) { bytes = in.readNBytes(LIMIT + 1); }
                if (bytes.length > LIMIT) throw MindMapService.limit();
                var sheets = new ArrayList<MapTopic>();
                int[] remaining = {2500};
                if (modern) {
                    var workbook = ModelJson.MAPPER.readTree(bytes);
                    if (!workbook.isArray()) throw invalid("无法读取 XMind 工作表");
                    for (var sheet : workbook) sheets.add(jsonTopic(sheet.path("rootTopic"), 0, remaining));
                } else {
                    var factory = DocumentBuilderFactory.newInstance();
                    factory.setNamespaceAware(true);
                    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
                    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
                    factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
                    var workbook = factory.newDocumentBuilder().parse(new ByteArrayInputStream(bytes)).getDocumentElement();
                    for (var sheet : children(workbook,"sheet")) {
                        for (var root : children(sheet,"topic")) sheets.add(xmlTopic(root, 0, remaining));
                    }
                }
                return root(sheets, title);
            }
        } finally { Files.deleteIfExists(temp); }
    }

    private static void count(int depth, int[] remaining) {
        if (depth > 32 || --remaining[0] < 0) throw MindMapService.limit();
    }

    private static MapTopic jsonTopic(JsonNode data, int depth, int[] remaining) {
        count(depth,remaining);
        String title = data.path("title").asString("");
        if (title.isBlank()) throw invalid("底稿中有未命名主题，请先为其添加标题");
        var notes = data.path("notes");
        String note = notes.path("plain").path("content").asString("");
        var children = new ArrayList<MapTopic>();
        for (String type : List.of("attached","detached")) {
            for (var child : data.path("children").path(type)) children.add(jsonTopic(child,depth + 1,remaining));
        }
        return new MapTopic(title,note,List.of(),children);
    }

    private static List<Element> children(Element parent, String name) {
        var result = new ArrayList<Element>();
        for (var child = parent.getFirstChild(); child != null; child = child.getNextSibling()) {
            if (child instanceof Element e && name.equals(e.getLocalName())) result.add(e);
        }
        return result;
    }

    private static MapTopic xmlTopic(Element data, int depth, int[] remaining) {
        count(depth,remaining);
        String title = children(data,"title").stream().map(Element::getTextContent).findFirst().orElse("");
        String note = children(data,"notes").stream().flatMap(n -> children(n,"plain").stream())
                .map(Element::getTextContent).findFirst().orElse("");
        var sub = new ArrayList<MapTopic>();
        for (var group : children(data,"children")) for (var topics : children(group,"topics")) {
            for (var child : children(topics,"topic")) sub.add(xmlTopic(child, depth + 1, remaining));
        }
        return new MapTopic(title,note,List.of(),sub);
    }

    private static MapTopic root(List<MapTopic> nodes, String name) {
        if (nodes.isEmpty()) throw invalid("底稿没有主题，请使用带标题或列表层级的大纲");
        return nodes.size() == 1 ? nodes.getFirst() : new MapTopic(name,"",List.of(),nodes);
    }

    private static final class Branch {
        final String title;
        final int level;
        final List<Branch> children = new ArrayList<>();
        final StringBuilder notes = new StringBuilder();
        Branch(String title, int level) { this.title = title; this.level = level; }
        MapTopic topic() { return new MapTopic(title, notes.toString().strip(), List.of(), children.stream().map(Branch::topic).toList()); }
    }

    private static MapTopic markdown(String text, String name) {
        var stack = new ArrayDeque<Branch>();
        var forest = new Branch(name, -1);
        stack.push(forest);
        int heading = 0, total = 0;
        String fence = null;
        for (String line : text.replaceFirst("^\\uFEFF","").split("\\R")) {
            String stripped = line.strip();
            boolean codeLine = fence != null;
            if (stripped.startsWith("\u0060\u0060\u0060") || stripped.startsWith("~~~")) {
                String marker = stripped.substring(0,3);
                if (fence == null) fence = marker; else if (fence.equals(marker)) fence = null;
                codeLine = true;
            }
            var h = HEADING.matcher(line.stripLeading());
            var b = BULLET.matcher(line);
            int level;
            String label;
            if (!codeLine && h.matches()) {
                heading = h.group(1).length(); level = heading; label = h.group(2);
            } else if (!codeLine && b.matches()) {
                level = heading + 1 + b.group(1).replace("\t","    ").length(); label = b.group(2);
            } else {
                if (!stripped.isEmpty() || !stack.peek().notes.isEmpty()) stack.peek().notes.append(line).append('\n');
                continue;
            }
            while (stack.peek().level >= level) stack.pop();
            if (stack.size() > 32 || ++total > 2500) throw MindMapService.limit();
            var next = new Branch(label.strip(), level);
            stack.peek().children.add(next);
            stack.push(next);
        }
        if (forest.children.isEmpty()) throw invalid("Markdown 底稿需要至少一个标题或列表项");
        if (forest.children.size() == 1 && forest.notes.toString().isBlank()) return forest.children.getFirst().topic();
        return forest.topic();
    }

    private static ServiceException invalid(String msg) { return new ServiceException("INVALID_REQUEST", 422, msg, false); }
}
