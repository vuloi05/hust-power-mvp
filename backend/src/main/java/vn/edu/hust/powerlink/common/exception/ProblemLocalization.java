package vn.edu.hust.powerlink.common.exception;

import java.util.Map;

final class ProblemLocalization {

    private static final String LANG_VI = "vi";
    private static final String LANG_JA = "ja";

    private static final LocalizedCopy DEFAULT_COPY = new LocalizedCopy(
            "Lỗi hệ thống",
            "Internal server error",
            "サーバー内部エラー",
            "Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.",
            "An unexpected error occurred. Please try again later.",
            "予期しないエラーが発生しました。しばらくしてから再度お試しください。"
    );

    private static final Map<String, LocalizedCopy> MESSAGES = Map.ofEntries(
            Map.entry("VALIDATION_ERROR", new LocalizedCopy(
                    "Dữ liệu yêu cầu không hợp lệ",
                    "Request validation failed",
                    "リクエストの検証に失敗しました",
                    "Một hoặc nhiều trường hoặc tiêu đề không hợp lệ.",
                    "One or more request fields or headers failed validation.",
                    "1つ以上の入力項目またはヘッダーが正しくありません。"
            )),
            Map.entry("UNAUTHORIZED_STAFF", new LocalizedCopy(
                    "Chưa xác thực nhân viên quầy",
                    "Staff authentication required",
                    "スタッフ認証が必要です",
                    "Thông tin đăng nhập hoặc mã xác thực không hợp lệ.",
                    "Invalid credentials or missing/expired Bearer token.",
                    "認証情報が無効、またはBearerトークンが不足・期限切れです。"
            )),
            Map.entry("INVALID_CREDENTIALS", new LocalizedCopy(
                    "Sai tên đăng nhập hoặc mật khẩu",
                    "Invalid username or password",
                    "ユーザー名またはパスワードが正しくありません",
                    "Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị vô hiệu hóa.",
                    "The username or password is incorrect, or the account has been disabled.",
                    "ユーザー名またはパスワードが誤っているか、アカウントが無効化されています。"
            )),
            Map.entry("INVALID_RESET_CODE", new LocalizedCopy(
                    "Mã đặt lại mật khẩu không hợp lệ",
                    "Invalid or expired reset code",
                    "再設定コードが無効または期限切れです",
                    "Mã đặt lại mật khẩu không đúng, đã hết hạn hoặc đã vượt quá số lần thử cho phép.",
                    "The password reset code is invalid, expired, or has exceeded the maximum attempts.",
                    "パスワード再設定コードが正しくないか、有効期限切れ、または試行回数上限を超えました。"
            )),
            Map.entry("MAIL_DELIVERY_FAILED", new LocalizedCopy(
                    "Không thể gửi email xác nhận",
                    "Unable to deliver verification email",
                    "確認メールを送信できません",
                    "Hệ thống tạm thời không gửi được email đặt lại mật khẩu. Vui lòng thử lại sau.",
                    "The system could not deliver the password reset email right now. Please try again later.",
                    "現在、パスワード再設定メールを送信できません。しばらくしてから再度お試しください。"
            )),
            Map.entry("DUPLICATE_USER", new LocalizedCopy(
                    "Tài khoản hoặc mã sinh viên đã tồn tại",
                    "User or student code already exists",
                    "ユーザー名または学籍番号が既に存在します",
                    "Tên đăng nhập hoặc mã sinh viên đã được đăng ký trong hệ thống.",
                    "The specified username or student code is already registered.",
                    "指定されたユーザー名または学籍番号は既に登録されています。"
            )),
            Map.entry("FORBIDDEN_STUDENT_SCOPE", new LocalizedCopy(
                    "Không có quyền truy cập phạm vi sinh viên",
                    "Access to student scope forbidden",
                    "学生スコープへのアクセスが禁止されています",
                    "Mã sinh viên hoặc vai trò không khớp với tài nguyên được yêu cầu.",
                    "Caller identity or role does not match the requested resource scope.",
                    "要求されたリソースの学生スコープまたは権限が一致しません。"
            )),
            Map.entry("FORBIDDEN_WALK_IN_DISABLED", new LocalizedCopy(
                    "Quầy hiện tắt cho mượn trực tiếp",
                    "Walk-in checkout disabled",
                    "未登録学生の窓口貸出は無効です",
                    "Quầy hiện tắt cho mượn trực tiếp đối với sinh viên chưa đăng ký tài khoản "
                            + "(vui lòng đăng ký hoặc giữ pin 5 phút trước).",
                    "Walk-in checkout is currently disabled for unregistered students "
                            + "(please register or place a 5-minute hold first).",
                    "現在、未登録学生向けの直接貸出は無効です"
                            + "（事前にアカウント登録または5分間の仮予約を行ってください）。"
            )),
            Map.entry("CONFLICT_WRONG_COUNTER", new LocalizedCopy(
                    "Phiếu giữ chỗ thuộc về quầy khác",
                    "Reservation belongs to another counter",
                    "別カウンターの仮予約です",
                    "Phiếu giữ chỗ này thuộc về quầy khác; không thể giao pin từ quầy hiện tại.",
                    "This hold belongs to a different counter and cannot be checked out here.",
                    "この仮予約は別のカウンターで作成されたため、現在のカウンターでは貸出できません。"
            )),
            Map.entry("FORBIDDEN_COUNTER_SCOPE", new LocalizedCopy(
                    "Thao tác ngoài phạm vi quầy được phân công",
                    "Counter scope forbidden",
                    "担当外のカウンター操作は禁止されています",
                    "Tài khoản nhân viên chỉ được phép thao tác trên quầy trực được phân công.",
                    "Staff accounts are restricted to operations on their assigned lending counter.",
                    "スタッフアカウントは割り当てられたカウンターでのみ操作できます。"
            )),
            Map.entry("RESOURCE_NOT_FOUND", new LocalizedCopy(
                    "Không tìm thấy tài nguyên",
                    "Resource not found",
                    "リソースが見つかりません",
                    "Không tìm thấy phòng, bàn, quầy hoặc giao dịch được yêu cầu.",
                    "The requested room, desk, counter, hold, or loan was not found.",
                    "指定された教室・座席・カウンター・予約・貸出が見つかりません。"
            )),
            Map.entry("OUT_OF_STOCK", new LocalizedCopy(
                    "Quầy đã hết pin dự phòng 100W",
                    "Counter out of 100W power banks",
                    "100Wモバイルバッテリーの在庫切れ",
                    "Quầy hiện không còn đủ pin hoặc dây nối dài khả dụng.",
                    "The selected counter does not have enough available stock.",
                    "選択したカウンターに十分な在庫がありません。"
            )),
            Map.entry("NO_FREE_PORTS", new LocalizedCopy(
                    "Bàn học không còn đủ cổng cắm trống",
                    "No free power ports available",
                    "空きコンセントがありません",
                    "Bàn học đã chọn không còn đủ cổng điện trống.",
                    "The selected desk does not have enough free outlet ports.",
                    "選択した座席に十分な空きポートがありません。"
            )),
            Map.entry("ACTIVE_LIMIT_REACHED", new LocalizedCopy(
                    "Đã đạt giới hạn đang hoạt động",
                    "Active limit reached",
                    "同時利用の上限に達しました",
                    "Mỗi sinh viên chỉ được giữ tối đa 1 chỗ ngồi, 1 giữ chỗ pin hoặc 1 lượt mượn.",
                    "Each student may hold at most one active desk, hold, or loan at a time.",
                    "同時に利用できる座席・仮予約・貸出は各1件までです。"
            )),
            Map.entry("HOLD_EXPIRED", new LocalizedCopy(
                    "Mã giữ pin 5 phút đã hết hạn",
                    "Quick hold has expired",
                    "仮予約の有効期限が切れました",
                    "Lượt giữ pin đã hết hạn hoặc không còn ở trạng thái chờ nhận.",
                    "The quick hold has expired or is no longer active.",
                    "仮予約の期限が切れたか、すでに無効になっています。"
            )),
            Map.entry("INVALID_STATE_TRANSITION", new LocalizedCopy(
                    "Chuyển trạng thái không hợp lệ",
                    "Invalid state transition",
                    "不正な状態遷移です",
                    "Không thể thực hiện thao tác ở trạng thái hiện tại.",
                    "This action cannot be performed in the current state.",
                    "現在の状態ではこの操作を実行できません。"
            )),
            Map.entry("RATE_LIMIT_EXCEEDED", new LocalizedCopy(
                    "Quá giới hạn tần suất yêu cầu",
                    "Rate limit exceeded",
                    "リクエスト回数の上限を超えました",
                    "Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi trước khi thử lại.",
                    "Too many requests sent. Please wait before retrying.",
                    "リクエストが多すぎます。しばらく待ってから再試行してください。"
            )),
            Map.entry("METHOD_NOT_ALLOWED", new LocalizedCopy(
                    "Phương thức HTTP không được hỗ trợ",
                    "Method not allowed",
                    "許可されていないHTTPメソッドです",
                    "Phương thức HTTP không hợp lệ cho đường dẫn này.",
                    "The HTTP method is not supported for this endpoint.",
                    "このエンドポイントでは指定されたHTTPメソッドはサポートされていません。"
            )),
            Map.entry("NOT_ACCEPTABLE", new LocalizedCopy(
                    "Định dạng phản hồi không được hỗ trợ",
                    "Not acceptable media type",
                    "受け入れ可能なメディアタイプではありません",
                    "Máy chủ chỉ hỗ trợ phản hồi định dạng JSON cho điểm cuối API này.",
                    "The requested Accept media type is not supported; this API produces JSON responses.",
                    "要求されたAcceptヘッダーの形式には対応していません。このAPIはJSON形式で応答します。"
            )),
            Map.entry("UNSUPPORTED_MEDIA_TYPE", new LocalizedCopy(
                    "Loại nội dung yêu cầu không được hỗ trợ",
                    "Unsupported media type",
                    "サポートされていないメディアタイプです",
                    "Vui lòng gửi dữ liệu yêu cầu với tiêu đề Content-Type là application/json.",
                    "The request Content-Type is not supported; please send application/json.",
                    "指定されたContent-Typeには対応していません。application/json形式で送信してください。"
            )),
            Map.entry("INTERNAL_ERROR", DEFAULT_COPY)
    );

    private ProblemLocalization() {
    }

    static String titleFor(String code, String language) {
        LocalizedCopy copy = MESSAGES.getOrDefault(code, DEFAULT_COPY);
        return switch (language) {
            case LANG_VI -> copy.viTitle();
            case LANG_JA -> copy.jaTitle();
            default -> copy.enTitle();
        };
    }

    static String detailFor(String code, String language) {
        LocalizedCopy copy = MESSAGES.getOrDefault(code, DEFAULT_COPY);
        return switch (language) {
            case LANG_VI -> copy.viDetail();
            case LANG_JA -> copy.jaDetail();
            default -> copy.enDetail();
        };
    }

    private record LocalizedCopy(
            String viTitle,
            String enTitle,
            String jaTitle,
            String viDetail,
            String enDetail,
            String jaDetail
    ) {
    }
}
