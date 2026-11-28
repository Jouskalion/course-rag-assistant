package com.courseqa.documents.repository;
import com.courseqa.documents.entity.ChunkEntity;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
@Mapper
public interface ChunkRepository extends BaseMapper<ChunkEntity> {
}
