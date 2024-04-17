
const transfomUser = (user) => {
    return {
        id: user._id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role
    }
}

export default transfomUser;