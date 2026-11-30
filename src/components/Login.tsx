import { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, Recycle, Leaf, ArrowRight, AlertCircle } from 'lucide-react';
import { Logo } from './Logo';
import api from '../api';

interface LoginProps {
  // ✅ role 인자를 추가하여 App.tsx에 권한 정보를 넘깁니다.
  onLoginSuccess: (nickname: string, role: string) => void;
  onGoToSignup: () => void;
}

export function Login({ onLoginSuccess, onGoToSignup }: LoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError('');

    try {
      const response = await api.post('/api/auth/login', {
        email: email,
        password: password,
      });

      // ✅ 백엔드 응답에서 role을 추가로 구조 분해 할당합니다.
      const { accessToken, refreshToken, nickname, role } = response.data;

      localStorage.setItem('accessToken', accessToken);
      localStorage.setItem('refreshToken', refreshToken);
      localStorage.setItem('nickname', nickname);
      localStorage.setItem('userEmail', email); 
      // ✅ 나중을 위해 로컬 스토리지에도 권한 정보를 저장합니다.
      localStorage.setItem('userRole', role);

      // ✅ 닉네임과 권한 정보를 함께 부모 컴포넌트로 전달합니다.
      onLoginSuccess(nickname, role);

    } catch (err: any) {
      if (err.response && err.response.data) {
        const serverMessage = typeof err.response.data === 'object' 
                              ? err.response.data.message 
                              : err.response.data;
        setError(serverMessage);
      } else {
        setError('서버와 연결할 수 없습니다. 네트워크 상태를 확인하세요.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex">
      {/* 왼쪽 섹션 - 브랜드 패널 (deep forest) */}
      <div className="hidden lg:flex w-[45%] bg-emerald-950 relative overflow-hidden flex-col justify-between p-12 xl:p-16">
        {/* 은은한 배경 장식 */}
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
            버리기 전에,
            <br />
            <span className="text-emerald-400">한 번만 확인하세요.</span>
          </h2>
          <p className="text-emerald-100/70 text-lg leading-relaxed">
            지역마다 다른 분리수거 규칙을
            <br />
            내가 사는 동네 기준으로 정확하게 알려드려요.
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

      {/* 오른쪽 섹션 - 로그인 폼 */}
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
            <h2 className="text-3xl font-bold text-stone-900 tracking-tight mb-2">다시 만나서 반가워요</h2>
            <p className="text-stone-500">계정에 로그인하고 우리 동네 규칙을 확인하세요.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-semibold text-stone-700 mb-2">이메일</label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full pl-12 pr-4 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-semibold text-stone-700 mb-2">비밀번호</label>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="비밀번호를 입력하세요"
                  className="w-full pl-12 pr-12 py-3.5 bg-white border border-stone-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10 text-stone-900 placeholder:text-stone-400 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400 hover:text-emerald-700 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-red-700 font-medium">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-4 bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white font-bold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:pointer-events-none"
            >
              <span>{isLoading ? '로그인 중...' : '로그인'}</span>
              {!isLoading && <ArrowRight className="w-5 h-5" />}
            </button>
          </form>

          <p className="text-center text-stone-500 text-sm mt-8">
            아직 계정이 없나요?{' '}
            <button
              onClick={onGoToSignup}
              className="text-emerald-700 font-bold hover:text-emerald-800 hover:underline underline-offset-4 transition-colors"
            >
              계정 만들기
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}