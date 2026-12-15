package vn.edu.hust.powerlink.config;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.apache.catalina.connector.Connector;
import org.apache.tomcat.util.buf.EncodedSolidusHandling;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.tomcat.TomcatConnectorCustomizer;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.filter.ShallowEtagHeaderFilter;
import vn.edu.hust.powerlink.vision.VisionPaths;

@Configuration(proxyBeanMethods = false)
public class WebConfig {

    private static final int ETAG_FILTER_ORDER = Ordered.LOWEST_PRECEDENCE - 10;
    private static final String STUDENT_LENDING_EVENTS_PATH = "/api/v1/me/lending/events";

    @Bean
    public FilterRegistrationBean<ShallowEtagHeaderFilter> shallowEtagHeaderFilter() {
        ShallowEtagHeaderFilter etagFilter = new SseBypassShallowEtagHeaderFilter();
        // Weak ETags allow Tomcat 11 HTTP compression (noCompressionStrongETag=true) while preserving 304 support.
        etagFilter.setWriteWeakETag(true);
        FilterRegistrationBean<ShallowEtagHeaderFilter> registration =
                new FilterRegistrationBean<>(etagFilter);
        // Apply ETag only to /api/v1/* so /api/health and /actuator/health stay allocation-free.
        registration.setUrlPatterns(List.of("/api/v1/*"));
        registration.setOrder(ETAG_FILTER_ORDER);
        return registration;
    }

    private static final class SseBypassShallowEtagHeaderFilter extends ShallowEtagHeaderFilter {

        @Override
        protected boolean shouldNotFilter(HttpServletRequest request) throws ServletException {
            String uri = request.getRequestURI();
            return STUDENT_LENDING_EVENTS_PATH.equals(uri)
                    || VisionPaths.isRoomEventsPath(uri)
                    || VisionPaths.isRoomCameraStreamPath(uri)
                    || super.shouldNotFilter(request);
        }
    }

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnClass({Connector.class, TomcatConnectorCustomizer.class})
    static class TomcatSolidusConfig {

        @Bean
        TomcatConnectorCustomizer encodedSolidusCustomizer() {
            // Pass %2F through Coyote so StrictHttpFirewall + RequestRejectedHandler return JSON 400.
            return connector -> connector.setEncodedSolidusHandling(
                    EncodedSolidusHandling.PASS_THROUGH.getValue()
            );
        }
    }
}
