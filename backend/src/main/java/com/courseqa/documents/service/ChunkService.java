// 负责人 B。
package com.courseqa.documents.service;
import com.baomidou.mybatisplus.spring.service.impl.ServiceImpl;
import com.courseqa.documents.entity.ChunkEntity;
import com.courseqa.documents.repository.ChunkRepository;
import org.springframework.stereotype.Service;
@Service
public class ChunkService extends ServiceImpl<ChunkRepository, ChunkEntity> {
}
