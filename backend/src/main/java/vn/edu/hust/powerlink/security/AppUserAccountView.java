package vn.edu.hust.powerlink.security;

public interface AppUserAccountView {

    Long getId();

    String getUsername();

    String getPasswordHash();

    String getRole();

    String getDisplayName();

    String getStudentCode();

    String getEmail();

    boolean isEmailVerified();

    String getAuthProvider();

    boolean isMustSetPassword();

    long getTokenVersion();

    Long getAssignedCounterId();

    String getCounterCode();

    String getAvatarUrl();

    boolean isEnabled();
}
