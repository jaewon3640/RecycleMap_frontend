import { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, User, Recycle, Leaf, ArrowRight, AlertCircle } from 'lucide-react';
import { Logo } from './Logo';
import api from '../api';

interface SignupProps {
  onGoToLogin: () => void;
}

export function Signup({ onGoToLogin }: SignupProps) {
  // 1. 상태 관리
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // 2. 서버 통신 함수 (handleSubmit)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // 프론트엔드 1차 검증
    if (!name || !email || !password || !confirmPassword) {
      setError('모든 필드를 입력해주세요');
      return;
    }

    if (password !== confirmPassword) {
      setError('비밀번호가 일치하지 않습니다');
      return;
    }

    setIsLoading(true);

    try {
      // 백엔드 API 호출 (DTO 필드명: email, password, passwordCheck, nickname)
      const response = await api.post('/api/auth/signup', {
        email: email,
        password: password,
        passwordCheck: confirmPassword,
        nickname: name
      });

      if (response.status === 200) {
        alert('회원가입 성공! 로그인 페이지로 이동합니다.');
        onGoToLogin();
      }
    } catch (err: any) {
      // 백엔드 GlobalExceptionHandler에서 합친 메시지를 출력
      if (err.response && err.response.data) {
        // 서버에서 보낸 ErrorResponse의 message 필드를 사용
        setError(err.response.data.message || '입력 정보를 확인해주세요.');
      } else {
        setError('서버와 연결할 수 없습니다. 백엔드가 실행 중인지 확인하세요.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // 3. UI 렌더링
  return (
    <div className="min-h-screen bg-stone-50 flex">
      {/* 왼쪽 섹션 - 브랜드 패널 (deep forest, 로그인과 동일 톤) */}
      <div className="hidden lg:flex w-[45%] bg-emerald-950 relative overflow-hidden flex-col justify-between p-12 xl:p-16">
        <div className="absolute -top-32 -right-32 w-96 h-96 rounded-full border-[40px] border-emerald-900/40"></div>
        <div className="absolute -bottom-40 -left-24 w-[28rem] h-[28rem] rounded-full border-[60px] border-emerald-900/30"></div>

        <div className="relative flex items-center gap-3">
          <div className="w-11 h-11 bg-emerald-400/10 border border-emerald-400/30 rounded-xl flex items-center justify-center">
            <Logo className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white tracking-tight">RecycleMap</h1>
            <p className="text-[11px] text-emerald-400 font-medium tracking-[0.2em] uppercase">Recycling Guide</p>
          </div>
        </div>

        <div className="relative space-y-6">
          <h2 className="text-4xl xl:text-5xl font-bold text-white leading-[1.15] tracking-tight">
            함께 만드는
            <br />
            <span className="text-emerald-400">깨끗한 동네.</span>
          </h2>
          <p className="text-emerald-100/70 text-lg leading-relaxed">
            RecycleMap 커뮤니티에 참여해서
            <br />
            올바른 분리수거 문화를 만들어가요.
          </p>

          <div className="flex gap-3 pt-2">
            <div className="flex items-center gap-2.5 bg-emerald-900/60 border border-emerald-800 rounded-full px-4 py-2">
              <Recycle className="w-4 h-4 text-emerald-400" />
              <span className="text-sm text-emerald-100 font-medium">지역별 맞춤 규칙</span>
            </div>
            <div className="flex items-center gap-2.5 bg-emerald-900/60 border border-emerald-800 rounded-full px-4 py-2">
              <Leaf className="w-4 h-4 text-emerald-400" />
              <span className="text-sm text-emerald-100 font-medium">배출 요일 안내</span>
            </div>
          </div>
        </div>

        <p className="relative text-emerald-100/40 text-xs">© 2026 RecycleMap. 지역 기반 분리수거 가이드</p>
      </div>

      {/* 오른쪽 섹션 - 회원가입 폼 */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          {/* 모바일에서만 보이는 로고 */}
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <Logo className="w-10 h-10" />
            <div>
              <h1 className="text-lg font-bold text-stone-900 tracking-tight">RecycleMap</h1>
              <p className="text-[11px] text-emerald-600 font-medium tracking-[0.2em] uppercase">Recycling Guide</p>
            </div>
          </div>

          <div className="mb-10">
            <h2 className="text-3xl font-bold text-stone-900 tracking-tight mb-2">시작해볼까요?</h2>
            <p className="text-stone-500">1분이면 계정을 만들 수 있어요.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Name */}
            <div>
              <label className="block text-sm font-semibold text-stone-700 mb-2">이름</label>
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="홍길동"
                  className="w-full pl-12 pr-4 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-semibold text-stone-700 mb-2">이메일</label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full pl-12 pr-4 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-semibold text-stone-700 mb-2">비밀번호</label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="최소 8자 이상"
                  className="w-full pl-12 pr-12 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400 hover:text-emerald-700 transition-colors">
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block text-sm font-semibold text-stone-700 mb-2">비밀번호 확인</label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="비밀번호 재입력"
                  className="w-full pl-12 pr-12 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
                <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400 hover:text-emerald-700 transition-colors">
                  {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* 에러 메시지 표시 영역 */}
            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-red-700 font-medium">{error}</p>
              </div>
            )}

            {/* Signup Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-4 bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
            >
              <span>{isLoading ? '계정 생성 중...' : '계정 만들기'}</span>
              {!isLoading && <ArrowRight className="w-5 h-5" />}
            </button>
          </form>

          <p className="text-center text-stone-500 text-sm mt-8">
            이미 계정이 있으신가요?{' '}
            <button
              onClick={onGoToLogin}
              className="text-emerald-700 font-bold hover:text-emerald-800 hover:underline underline-offset-4 transition-colors"
            >
              로그인
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}