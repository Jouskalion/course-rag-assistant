package com.courseqa.documents.service;

import com.courseqa.common.ModelJson;
import com.courseqa.common.ServiceException;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/** Validate the editable snapshot and collect its document references before entering the write transaction. */
final class StudyContent {
    private StudyContent() {}
    static Set<UUID> documentIds(String kind, String json) {
        var ids = new HashSet<UUID>();
        try {
            var root = ModelJson.MAPPER.readTree(json);
            if (!root.isObject() || root.path("version").asInt(0) != 1) throw invalid();
            switch (kind) {
                case "assignment", "syllabus", "comparison" -> {
                    requireString(root, "input", 32000);
                    requireString(root, "columns", 1000);
                    var sources = root.path("sourceIds");
                    if (!sources.isNull()) for (var id : array(sources,100)) ids.add(UUID.fromString(id.asString()));
                    var resultSources = root.get("resultSourceIds");
                    if (resultSources != null) for (var id : array(resultSources,100)) ids.add(UUID.fromString(id.asString()));
                    var headings = array(root.path("headings"),6);
                    for (var h : headings) if (!h.isString() || h.asString().length()>100) throw invalid();
                    for (var row : array(root.path("rows"),60)) {
                        requireString(row,"label",4000);
                        if (!row.path("studied").isBoolean()) throw invalid();
                        var cells = array(row.path("cells"),6);
                        if (cells.size()!=headings.size()) throw invalid();
                        for (var cell : cells) {
                            if (!cell.path("checked").isBoolean()) throw invalid();
                            requireString(cell,"error",4000);
                            for (var e : array(cell.path("evidence"),3)) {
                                source(e, ids);
                                requireString(e,"quote",1000);
                                requireString(e,"role",80);
                            }
                        }
                    }
                }
                case "lab" -> {
                    requireString(root,"input",4000);
                    requireString(root,"schedule",4000);
                    int step=root.path("step").asInt(-1);
                    if(step<0 || step>36 || !root.path("solved").isBoolean()) throw invalid();
                    array(root.path("choice"),36);
                    requireString(root,"feedback",4000);
                    requireString(root,"verdict",40);
                }
                case "region" -> {
                    source(root.path("source"),ids);
                    requireString(root,"text",3200);
                    requireString(root,"context",1800);
                    requireString(root,"question",2000);
                    if (!root.path("image").asString("").startsWith("data:image/jpeg;base64,")) throw invalid();
                    var box = root.path("box");
                    double x=box.path("x").asDouble(-1), y=box.path("y").asDouble(-1);
                    double w=box.path("w").asDouble(-1), h=box.path("h").asDouble(-1);
                    if (x<0 || y<0 || w<=0 || h<=0 || x+w>1.000001 || y+h>1.000001) throw invalid();
                }
                default -> throw invalid();
            }
        } catch (RuntimeException ex) { throw invalid(); }
        return ids;
    }
    private static JsonNode array(JsonNode value, int limit) {
        if (!value.isArray() || value.size()>limit) throw invalid();
        return value;
    }
    private static void requireString(JsonNode node, String field, int max) {
        var value = node.get(field);
        if (value==null || !value.isString() || value.asString().length()>max) throw invalid();
    }
    private static void source(JsonNode node, Set<UUID> ids) {
        ids.add(UUID.fromString(node.path("document_id").asString("")));
        if (node.path("page_no").asInt(0)<1) throw invalid();
        requireString(node,"file_name",512);
    }
    static ServiceException invalid() { return new ServiceException("INVALID_REQUEST",422,"学习记录的内容格式或长度有误。",false); }
}
