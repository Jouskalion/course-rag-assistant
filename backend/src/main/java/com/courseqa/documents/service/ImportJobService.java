// 负责人 B。
package com.courseqa.documents.service;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.courseqa.documents.entity.ImportJobEntity;
import com.courseqa.documents.repository.ImportJobRepository;
import org.springframework.stereotype.Service;
@Service
public class ImportJobService extends ServiceImpl<ImportJobRepository, ImportJobEntity> {
}
