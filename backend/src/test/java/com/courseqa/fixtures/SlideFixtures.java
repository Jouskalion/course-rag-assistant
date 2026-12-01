package com.courseqa.fixtures;

import java.awt.Color;
import java.awt.geom.Rectangle2D;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.apache.poi.hslf.usermodel.HSLFSlideShow;
import org.apache.poi.sl.usermodel.Slide;
import org.apache.poi.xslf.usermodel.XMLSlideShow;

/** Creates native Office files for packaged-server tests without committing binary fixtures. */
public final class SlideFixtures {
    private SlideFixtures() {}

    private static void writeSlide(Slide<?, ?> slide, String title, String... points) {
        textBox(slide, title, 40, 50, 28, new Color(20, 70, 81));
        int y = 125;
        for (String point : points) {
            textBox(slide, point, 46, y, 19, new Color(34, 55, 78));
            y += 63;
        }
    }

    private static void textBox(Slide<?, ?> slide, String text, int x, int y, double points, Color color) {
        var box = slide.createTextBox();
        box.setAnchor(new Rectangle2D.Double(x, y, 625, 60));
        box.setText(text);
        for (var paragraph : box.getTextParagraphs()) {
            for (var run : paragraph.getTextRuns()) {
                run.setFontFamily("Noto Sans CJK SC");
                run.setFontSize(points);
                run.setFontColor(color);
            }
        }
    }

    private static void outline(Path file, String entry, String content) throws IOException {
        try (var zip = new ZipOutputStream(Files.newOutputStream(file))) {
            zip.putNextEntry(new ZipEntry(entry));
            zip.write(content.getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }

    public static void main(String[] args) throws IOException {
        Path dir = Path.of(args[0]);
        Files.createDirectories(dir);
        try (var ppt = new HSLFSlideShow(); var out = Files.newOutputStream(dir.resolve("事务基础.ppt"))) {
            writeSlide(ppt.createSlide(), "事务隔离", "隔离级别：控制事务之间可见的数据。", "读已提交：每次读取都观察已提交版本。");
            ppt.createSlide();
            writeSlide(ppt.createSlide(), "实验归档", "The database lab archive code is CEDAR-417.");
            writeSlide(ppt.createSlide(), "故障恢复", "日志：记录事务产生的修改。", "检查点：缩短重做范围。");
            ppt.write(out);
        }
        try (var pptx = new XMLSlideShow(); var out = Files.newOutputStream(dir.resolve("并发控制.pptx"))) {
            writeSlide(pptx.createSlide(), "事务隔离", "可重复读：同一事务多次读取同一行，得到相同的值。", "并发异常：隔离级别决定哪些异常可能出现。");
            writeSlide(pptx.createSlide(), "锁协议", "共享锁：多个事务可以同时读取。", "排他锁：独占数据项的写权限。");
            writeSlide(pptx.createSlide(), "多版本控制", "快照：根据可见性选择记录版本。", "版本链：保存一行数据的历史版本。",
                    "The snapshot case uses archive code CEDAR-417.");
            pptx.write(out);
        }
        try (var pptx = new XMLSlideShow(); var out = Files.newOutputStream(dir.resolve("空课件.pptx"))) {
            pptx.createSlide();
            pptx.write(out);
        }
        Files.writeString(dir.resolve("复习底稿.md"), "# 期末复习\n个人复习计划\n## 事务隔离\n保留我的课堂笔记\n- 自测题\n", StandardCharsets.UTF_8);
        outline(dir.resolve("课堂底稿.xmind"), "content.json", """
                [{"id":"sheet","rootTopic":{"id":"root","title":"课堂提纲","children":{"attached":[
                {"id":"first","title":"事务隔离","notes":{"plain":{"content":"先保留手写笔记"}},"children":{"attached":[
                {"id":"sub","title":"课堂例题"}]}}]}}}]
                """);
        outline(dir.resolve("旧版底稿.xmind"), "content.xml", """
                <xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0"><sheet><topic><title>工作笔记</title>
                <children><topics type="attached"><topic><title>我的章节</title><notes><plain>原有笔记</plain></notes></topic>
                </topics></children></topic></sheet></xmap-content>
                """);
    }
}
