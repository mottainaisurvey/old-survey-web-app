
const transfomFormData = (formData) => {
    return {
        ...formData,
        bin_type: formData.binType,
        bin_qty_per_pickup: formData.binQuantity,
        building_id: formData.buildingId,
        if_wheelie_bin_is_it: formData.wheelieBinType,
        customer_type: formData.customerType,
    }
}

export default transfomFormData;