// 负责人 B。业务未实现时明确返回 501，不返回虚构业务数据。
package com.courseqa.documents.controller;
import com.courseqa.contracts.dto.ImportJob;
import com.courseqa.documents.service.DocumentService;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
@RestController
@RequestMapping("/api/v1")
public class ImportJobController {
    private final DocumentService service;

    public ImportJobController(DocumentService service) {
        this.service = service;
    }

    @GetMapping(value="/import-jobs/{job_id}")
    public ResponseEntity<ImportJob> getImportJob(@PathVariable(value="job_id") UUID job_id) {
        return ResponseEntity.ok(service.getJob(job_id));
    }
}
