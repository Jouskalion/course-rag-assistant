package com.courseqa.documents.controller;

import com.courseqa.contracts.dto.*;
import com.courseqa.documents.service.MindMapImport;
import com.courseqa.documents.service.MindMapService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/knowledge-bases/{course}/mind-maps")
public class MindMapController {
    private final MindMapService maps;
    public MindMapController(MindMapService maps) { this.maps = maps; }

    @GetMapping
    public MindMapList list(@PathVariable("course") UUID course) { return maps.list(course); }

    @GetMapping("/{id}")
    public SavedMindMap get(@PathVariable("course") UUID course, @PathVariable("id") UUID id) { return maps.get(course,id); }

    @PutMapping("/{id}")
    public SavedMindMap save(@PathVariable("course") UUID course, @PathVariable("id") UUID id, @Valid @RequestBody MapTopic root) {
        return maps.saveVersion(course,id,root);
    }

    @PostMapping(value = "/import", consumes = "multipart/form-data")
    public MapTopic importOutline(@PathVariable("course") UUID course, @RequestPart("file") MultipartFile file) {
        maps.requireCourse(course);
        return MindMapImport.read(file);
    }

    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable("course") UUID course, @PathVariable("id") UUID id) { maps.deleteVersion(course,id); }
}
