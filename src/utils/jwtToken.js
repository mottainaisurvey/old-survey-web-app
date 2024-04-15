import jwt from 'jsonwebtoken';

const createJwtToken = (user) => {
    const token = jwt.sign({
        id: user._id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
    }, "sjdhasjkdhaskj", { expiresIn: '1h' });
    return token;
}

const verifyToken = (token) => {
    let t = token.split('Bearer ')[1];
    return jwt.verify(t, 'sjdhasjkdhaskj');
}

export { createJwtToken, verifyToken };