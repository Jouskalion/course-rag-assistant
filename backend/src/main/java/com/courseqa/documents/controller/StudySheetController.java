package com.courseqa.documents.controller;

import com.courseqa.contracts.dto.StudySheet;
import com.courseqa.contracts.dto.StudySheetList;
import com.courseqa.contracts.dto.StudySheetWrite;
import com.courseqa.documents.service.StudySheetService;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/knowledge-bases/{course}/study-sheets")
public class StudySheetController {
    private final StudySheetService sheets;

    public StudySheetController(StudySheetService sheets) { this.sheets = sheets; }

    @GetMapping
    public StudySheetList list(@PathVariable("course") UUID course) { return sheets.list(course); }

    @GetMapping("/{id}")
    public StudySheet get(@PathVariable("course") UUID course, @PathVariable("id") UUID id) { return sheets.get(course, id); }

    @PutMapping("/{id}")
    public StudySheet put(@PathVariable("course") UUID course, @PathVariable("id") UUID id, @Valid @RequestBody StudySheetWrite body) {
        return sheets.put(course, id, body);
    }

    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable("course") UUID course, @PathVariable("id") UUID id, @RequestParam("revision") int revision) {
        sheets.delete(course, id, revision);
    }
}
