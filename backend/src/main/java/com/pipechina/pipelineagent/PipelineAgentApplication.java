package com.pipechina.pipelineagent;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class PipelineAgentApplication {

    public static void main(String[] args) {
        SpringApplication.run(PipelineAgentApplication.class, args);
    }
}
