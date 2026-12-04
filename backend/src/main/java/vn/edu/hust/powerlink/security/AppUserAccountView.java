package vn.edu.hust.powerlink.security;

public interface AppUserAccountView {

    Long getId();

    String getUsername();

    String getPasswordHash();

    String getRole();

    String getDisplayName();

    String getStudentCode();

    String getEmail();

    String getAuthProvider();

    boolean isMustSetPassword();

    long getTokenVersion();

    Long getAssignedCounterId();

    String getCounterCode();

    boolean isEnabled();
}
