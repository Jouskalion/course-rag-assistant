package com.courseqa.documents.repository;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.courseqa.documents.entity.StudySheetEntity;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface StudySheetRepository extends BaseMapper<StudySheetEntity> {}
