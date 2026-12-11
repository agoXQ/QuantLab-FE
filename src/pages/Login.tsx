import { useState } from 'react';
import { Card, Form, Input, Button, Typography, Divider, App } from 'antd';
import { MailOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { userApi } from '@/api/user';
import { useTokenStore } from '@/store/auth';
import { ApiError } from '@/api/client';
import BrandIcon from '@/components/BrandIcon';
import { loginDestination, loginPath } from '@/utils/loginRedirect';

const { Title, Text } = Typography;
const usernameHint = '用户名须为 3–64 位，可使用英文字母、数字、下划线、点和连字符';
const usernamePattern = /^[a-zA-Z0-9_.-]{3,64}$/;
const authErrorMessages: Record<string, string> = {
  'username is invalid': usernameHint,
  'email format is invalid': '请输入有效的邮箱地址',
  'email is required': '请输入邮箱',
  'password is too weak': '密码至少 8 位',
  'email is already taken': '该邮箱已注册，请登录',
  'username is already taken': '该用户名已被使用',
  'invalid credentials': '邮箱或密码不正确',
  'account is suspended': '该账户已暂停使用',
  'account is banned': '该账户已停用',
  'account is deleted': '该账户已注销',
};

export default function Login() {
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'register' ? 'register' : 'login';
  const destination = loginDestination(params.get('next'));
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { message } = App.useApp();
  const login = useTokenStore((s) => s.login);
  const [form] = Form.useForm();

  const onFinish = async (values: Record<string, string>) => {
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await userApi.login({ email: values.email, password: values.password });
        login({ access_token: res.access_token, refresh_token: res.refresh_token, user_id: res.user_id });
      } else {
        // Register endpoint returns only user_id (per user.proto); auto-login
        // so the user lands in the app without a second round-trip.
        await userApi.register({
          username: values.username.trim(),
          email: values.email,
          password: values.password,
        });
        const res = await userApi.login({ email: values.email, password: values.password });
        login({ access_token: res.access_token, refresh_token: res.refresh_token, user_id: res.user_id });
      }
      message.success(mode === 'login' ? '登录成功' : '注册成功');
      navigate(destination, { replace: true });
    } catch (e) {
      const validation = e instanceof ApiError && e.status < 500
        ? authErrorMessages[e.message.replace(/^\[\d+\]\s*/, '')]
        : undefined;
      message.error(validation ?? (mode === 'login' ? '登录失败，请稍后重试' : '注册失败，请稍后重试'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="login-page"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0b0e11',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Subtle grid backdrop */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage:
            'linear-gradient(rgba(22,199,132,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(22,199,132,0.03) 1px, transparent 1px)',
          backgroundSize: '40px 40px',
          maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 70%)',
        }}
      />
      <Card
        style={{
          width: 'min(400px, calc(100vw - 32px))',
          background: '#161b22',
          border: '1px solid #2a313c',
          position: 'relative',
          zIndex: 1,
        }}
      >
        <Link to="/welcome">返回首页</Link>
        <div style={{ textAlign: 'center', margin: '16px 0 28px' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
            <BrandIcon size={48} />
          </div>
          <Title level={4} style={{ margin: 0, marginBottom: 4 }}>
            QuantLab
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            量化策略实验室
          </Text>
        </div>

        <div style={{ display: 'flex', gap: 0, marginBottom: 24, background: '#0d1117', borderRadius: 6, padding: 3 }}>
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={loading}
              onClick={() => navigate(loginPath(destination, m === 'register'), { replace: true })}
              style={{
                flex: 1,
                padding: '7px 0',
                border: 'none',
                borderRadius: 4,
                background: mode === m ? '#16c784' : 'transparent',
                color: mode === m ? '#0b0e11' : '#8b949e',
                fontWeight: 600,
                fontSize: 13,
                cursor: 'pointer',
                transition: 'all 0.2s',
              }}
            >
              {m === 'login' ? '登录' : '注册'}
            </button>
          ))}
        </div>

        <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false}>
          {mode === 'register' && (
            <Form.Item name="username" label="用户名" extra={usernameHint}
              rules={[
                { required: true, whitespace: true, message: '请输入用户名' },
                { pattern: usernamePattern, transform: (value) => value?.trim(), message: usernameHint },
              ]}>
              <Input prefix={<UserOutlined />} autoComplete="username" size="large" />
            </Form.Item>
          )}
          <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }, { type: 'email', message: '邮箱格式不正确' }]}>
            <Input prefix={<MailOutlined />} type="email" autoComplete="email" size="large" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }, { min: 8, message: '密码至少 8 位' }]}>
            <Input.Password prefix={<LockOutlined />} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} size="large" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 12 }}>
            <Button type="primary" htmlType="submit" block size="large" loading={loading}>
              {mode === 'login' ? '登录' : '创建账户'}
            </Button>
          </Form.Item>
        </Form>

        <Divider style={{ margin: '12px 0', borderColor: '#21262d' }} />
        <div style={{ textAlign: 'center' }}>
          {mode === 'login' ? (
            <Text style={{ fontSize: 12, color: '#8b949e' }}>
              还没有账户？
              <Link to={loginPath(destination, true)} style={{ color: '#16c784', marginLeft: 4 }}>
                立即注册
              </Link>
            </Text>
          ) : (
            <Text style={{ fontSize: 12, color: '#8b949e' }}>
              已有账户？
              <Link to={loginPath(destination)} style={{ color: '#16c784', marginLeft: 4 }}>
                去登录
              </Link>
            </Text>
          )}
        </div>
      </Card>
    </div>
  );
}
