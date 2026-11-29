package com.courseqa.db;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.sqlite.SQLiteConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
@Configuration
public class DatabaseConfig {
    @Bean
    public DataSource dataSource(@Value("${app.home}") String appHome,@Value("${app.data-dir}") String dataDir) throws Exception {
        Path root=Path.of(appHome).toAbsolutePath().normalize();
        Path data=root.resolve(dataDir).normalize();Files.createDirectories(data);
        SQLiteConfig sqlite=new SQLiteConfig();sqlite.enforceForeignKeys(true);sqlite.setBusyTimeout(5000);
        HikariConfig config=new HikariConfig();config.setJdbcUrl("jdbc:sqlite:"+data.resolve("courseqa.db"));
        config.setDataSourceProperties(sqlite.toProperties());config.setMaximumPoolSize(4);
        HikariDataSource source=new HikariDataSource(config);
        try(var conn=source.getConnection()) {MigrationRunner.migrate(conn);}
        catch(Exception ex){source.close();throw ex;}
        return source;
    }
}
