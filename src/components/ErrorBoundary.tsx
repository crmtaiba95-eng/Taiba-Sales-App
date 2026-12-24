import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ غير متوقع في التطبيق.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'حدث خطأ تقني أثناء الاتصال بقاعدة البيانات أو معالجة الطلب.';
      if (this.state.message.includes('Quota exceeded')) {
        friendly = 'تم بلوغ الحد اليومي المجاني لقاعدة البيانات. يرجى المحاولة لاحقاً أو ترقية الخطة.';
      } else if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'ليست لديك الصلاحية الكافية لتنفيذ هذه العملية. تأكد من تسجيل الدخول بحساب فريق المبيعات المعتمد.';
      }

      return (
        <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6" dir="rtl">
          <div className="max-w-lg w-full bg-white border border-[#DDE5E1] rounded-xl p-6 space-y-4">
            <h2 className="font-display font-bold text-xl text-[#154035]">
              تعذر إتمام العملية
            </h2>
            <p className="text-sm text-[#4B5B55] leading-relaxed">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] rounded-lg transition-colors"
            >
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
